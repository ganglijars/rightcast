// Live data. Each source only runs while a widget (or the gallery) needs it.
import fs from 'node:fs/promises';
import os from 'node:os';
import * as native from './native.js';

const HISTORY = 60;

class History {
  #items = [];
  push(v) { this.#items = [...this.#items, v].slice(-HISTORY); return this.#items; }
}

function cpuSource() {
  const hist = new History();
  const sample = () => os.cpus().reduce((t, { times: c }) => {
    t.idle += c.idle;
    t.all += c.user + c.nice + c.sys + c.idle + c.irq;
    return t;
  }, { idle: 0, all: 0 });
  let prev = sample();
  return {
    every: 1500,
    read() {
      const now = sample();
      const all = now.all - prev.all, idle = now.idle - prev.idle;
      prev = now;
      const pct = all > 0 ? Math.max(0, Math.min(100, 100 * (1 - idle / all))) : 0;
      return { pct, history: hist.push(pct) };
    },
  };
}

function ramSource() {
  const hist = new History();
  return {
    every: 2000,
    read() {
      const total = os.totalmem(), used = total - os.freemem();
      const pct = (100 * used) / total;
      return { pct, used, total, history: hist.push(pct) };
    },
  };
}

/** Like Task Manager: add up each engine over all processes, then report the busiest engine. */
export function gpuLoad(items) {
  const engines = new Map();
  for (const { name, value } of items) {
    const engine = name.replace(/^pid_\d+_/, '');
    engines.set(engine, (engines.get(engine) ?? 0) + value);
  }
  return Math.min(100, Math.max(0, ...engines.values()));
}

function gpuSource() {
  const hist = new History();
  const c = new native.Counters({
    load: '\\GPU Engine(*)\\Utilization Percentage',
    mem: '\\GPU Adapter Memory(*)\\Dedicated Usage',
  });
  return {
    every: 2000,
    warmup: () => c.collect(),
    async read() {
      await c.collect();
      const load = c.read('load');
      if (!load) return { present: false };
      const pct = gpuLoad(load);
      const mem = Math.max(0, ...(c.read('mem') ?? []).map((i) => i.value));
      return { present: true, pct, mem, history: hist.push(pct) };
    },
    stop: () => c.close(),
  };
}

/** Merges "chrome", "chrome#1", ... into one row per app. */
export function groupProcesses(cpu, mem, cores) {
  const rows = new Map();
  const add = (items, key, scale) => {
    for (const { name, value } of items) {
      const app = name.replace(/#\d+$/, '');
      if (app === '_Total' || app === 'Idle') continue;
      const row = rows.get(app) ?? { name: app, cpu: 0, mem: 0 };
      row[key] += value * scale;
      rows.set(app, row);
    }
  };
  add(cpu, 'cpu', 1 / cores);
  add(mem, 'mem', 1);
  const top = (key) => [...rows.values()].sort((a, b) => b[key] - a[key]).slice(0, 12);
  return { cpu: top('cpu'), mem: top('mem') };
}

function processSource() {
  const c = new native.Counters({
    cpu: '\\Process(*)\\% Processor Time',
    mem: '\\Process(*)\\Working Set - Private',
  });
  return {
    every: 3000,
    warmup: () => c.collect(),
    async read() {
      await c.collect();
      return groupProcesses(c.read('cpu') ?? [], c.read('mem') ?? [], os.cpus().length);
    },
    stop: () => c.close(),
  };
}

function networkSource() {
  const down = new History(), up = new History();
  let prev = native.networkTotals(), at = performance.now();
  return {
    every: 1000,
    read() {
      const now = native.networkTotals(), t = performance.now();
      const secs = (t - at) / 1000;
      // Totals drop, or jump, when an adapter comes or goes. That is not traffic.
      const same = now && prev && now.count === prev.count && secs > 0 && secs < 10;
      const rate = (k) => (same ? Math.max(0, now[k] - prev[k]) / secs : 0);
      const d = rate('down'), u = rate('up');
      prev = now;
      at = t;
      return { connected: Boolean(now?.count), down: d, up: u, downHistory: down.push(d), upHistory: up.push(u) };
    },
  };
}

function driveSource() {
  return {
    every: 30000,
    async read() {
      const all = await Promise.all(native.driveLetters().map(async (letter) => {
        try {
          const s = await fs.statfs(`${letter}\\`);
          const total = s.blocks * s.bsize;
          if (!total) return null;
          return { letter, label: await native.driveLabel(letter), total, free: s.bavail * s.bsize };
        } catch {
          return null; // An empty card reader, or a drive pulled mid-read.
        }
      }));
      return { drives: all.filter(Boolean) };
    },
  };
}

const FACTORIES = {
  cpu: cpuSource,
  ram: ramSource,
  gpu: gpuSource,
  processes: processSource,
  network: networkSource,
  drives: driveSource,
  battery: () => ({ every: 20000, read: native.battery }),
  bin: () => ({ every: 10000, read: native.recycleBin }),
};

export class Sources {
  #running = new Map(); #emit; #factories; #paused = false;
  latest = {};

  constructor(emit, extra = {}) {
    this.#emit = emit;
    this.#factories = { ...FACTORIES, ...extra };
  }

  setNeeded(keys) {
    const want = new Set(this.#paused ? [] : keys);
    for (const key of this.#running.keys()) if (!want.has(key)) this.#stop(key);
    for (const key of want) if (!this.#running.has(key)) this.#start(key);
  }

  pause(paused, keys) {
    this.#paused = paused;
    this.setNeeded(keys);
  }

  /** Read one source now instead of waiting for its turn. */
  refresh(key) { this.#running.get(key)?.run(); }

  #start(key) {
    const job = { timer: null, stopped: false, busy: false, src: null, run: null };
    this.#running.set(key, job);
    const schedule = (ms) => { if (!job.stopped) job.timer = setTimeout(job.run, ms); };
    job.run = async () => {
      if (job.busy || job.stopped) return;
      clearTimeout(job.timer);
      job.busy = true;
      try {
        if (!job.src) {
          job.src = this.#factories[key]();
          if (job.src.warmup) { await job.src.warmup(); job.busy = false; schedule(700); return; }
        }
        const value = await job.src.read();
        if (!job.stopped && value !== undefined) {
          this.latest[key] = value;
          this.#emit(key, value);
        }
      } catch (e) {
        console.error(`Source ${key} failed:`, e);
      } finally {
        job.busy = false;
        if (job.stopped) job.src?.stop?.();
      }
      schedule(job.src?.every ?? 30000);
    };
    // A short head start gives rate-based sources something to compare against.
    if (key === 'cpu' || key === 'network') {
      job.src = this.#factories[key]();
      schedule(500);
    } else {
      job.run();
    }
  }

  #stop(key) {
    const job = this.#running.get(key);
    this.#running.delete(key);
    job.stopped = true;
    clearTimeout(job.timer);
    if (!job.busy) job.src?.stop?.();
  }
}
