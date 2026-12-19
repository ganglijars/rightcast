// Everything that changes the user's widgets goes through here. No Electron in
// this file, so all of it can be tested directly.
import { randomUUID } from 'node:crypto';
import { CATALOG, defaultOpts } from '../shared/catalog.js';
import { GRID, clampRect, findSpot, resolveDisplay, snap } from '../shared/layout.js';
import { cleanOpts, cleanSettings, cleanWidget } from './store.js';

const PREVIOUS = 'Previous layout';
const displayRef = (d) => ({ id: d.id, x: d.x, y: d.y, width: d.width, height: d.height });

export class Model {
  #undo = []; #lastKey = ''; #lastAt = 0;

  /** displays(): [{id, x, y, width, height, primary}], work areas in screen coordinates. */
  constructor(data, displays) {
    this.data = data;
    this.displays = displays;
  }

  get canUndo() { return this.#undo.length > 0; }
  find(id) { return this.data.widgets.find((w) => w.id === id); }

  /** Widgets as they should appear now: on a connected display, inside its bounds. */
  placed() {
    const displays = this.displays();
    return this.data.widgets.map((w) => {
      const d = resolveDisplay(w.display, displays);
      return { ...w, ...clampRect(w, d), displayId: d.id };
    });
  }

  #snapshot(key = '') {
    const now = Date.now();
    // Typing into an option or holding an arrow key is one step, not fifty.
    const same = key && key === this.#lastKey && now - this.#lastAt < 1000;
    this.#lastKey = key;
    this.#lastAt = now;
    if (same) return;
    this.#undo.push(structuredClone({ widgets: this.data.widgets, states: this.data.states }));
    if (this.#undo.length > 50) this.#undo.shift();
  }

  undo() {
    const s = this.#undo.pop();
    this.#lastKey = '';
    if (!s) return false;
    this.data.widgets = s.widgets;
    this.data.states = { ...s.states, ...this.data.states };
    return true;
  }

  add(type, displayId) {
    if (!Object.hasOwn(CATALOG, type)) return null;
    const c = CATALOG[type], displays = this.displays();
    const d = displays.find((x) => x.id === displayId) ?? displays.find((x) => x.primary) ?? displays[0];
    const taken = this.placed().filter((w) => w.displayId === d.id);
    this.#snapshot();
    const w = cleanWidget({
      id: randomUUID(), type, display: displayRef(d), ...findSpot(taken, c.w, c.h, d), opts: defaultOpts(type),
    });
    this.data.widgets.push(w);
    return w;
  }

  duplicate(id) {
    const src = this.placed().find((w) => w.id === id);
    if (!src) return null;
    const d = this.displays().find((x) => x.id === src.displayId);
    const taken = this.placed().filter((w) => w.displayId === d.id);
    this.#snapshot();
    const w = cleanWidget({ ...structuredClone(src), id: randomUUID(), display: displayRef(d), ...findSpot(taken, src.w, src.h, d) });
    this.data.widgets.push(w);
    if (this.data.states[id]) this.data.states[w.id] = structuredClone(this.data.states[id]);
    return w;
  }

  place({ id, x, y, w, h, displayId }) {
    const widget = this.find(id);
    const d = this.displays().find((v) => v.id === displayId);
    if (!widget || !d || ![x, y, w, h].every(Number.isFinite)) return false;
    const [minW, minH] = CATALOG[widget.type].min;
    this.#snapshot(`place ${id}`);
    Object.assign(widget, clampRect({
      x: snap(x), y: snap(y), w: Math.max(minW, snap(w)), h: Math.max(minH, snap(h)),
    }, d), { display: displayRef(d) });
    return true;
  }

  /** Next display over, same relative corner, first free spot. */
  moveToNextDisplay(id) {
    const displays = this.displays();
    const cur = this.placed().find((w) => w.id === id);
    if (!cur || displays.length < 2) return false;
    const next = displays[(displays.findIndex((d) => d.id === cur.displayId) + 1) % displays.length];
    const taken = this.placed().filter((w) => w.displayId === next.id);
    return this.place({ id, ...findSpot(taken, cur.w, cur.h, next), displayId: next.id });
  }

  update({ id, opts, style, accent }) {
    const w = this.find(id);
    if (!w) return false;
    this.#snapshot(`update ${id} ${Object.keys(opts ?? { style, accent })}`);
    if (opts) w.opts = cleanOpts(w.type, { ...w.opts, ...opts });
    const c = cleanWidget({ ...w, ...(style !== undefined && { style }), ...(accent !== undefined && { accent }) });
    w.style = c.style;
    w.accent = c.accent;
    return true;
  }

  remove(id) {
    if (!this.find(id)) return false;
    this.#snapshot();
    this.data.widgets = this.data.widgets.filter((w) => w.id !== id);
    if (!this.data.presets.some((p) => p.widgets.some((w) => w.id === id))) delete this.data.states[id];
    return true;
  }

  saveState(id, state) {
    if (!this.find(id) || state === null || typeof state !== 'object') return false;
    this.data.states[id] = state;
    return true;
  }

  settings(patch) {
    this.data.settings = cleanSettings({ ...this.data.settings, ...patch });
  }

  savePreset(name) {
    name = String(name ?? '').trim().slice(0, 40);
    if (!name) return false;
    const widgets = structuredClone(this.data.widgets);
    const hit = this.data.presets.find((p) => p.name === name);
    if (hit) hit.widgets = widgets; else this.data.presets.push({ name, widgets });
    return true;
  }

  /** Switches layout. What was on screen is kept as "Previous layout", so nothing is lost. */
  applyPreset(name) {
    const p = this.data.presets.find((v) => v.name === name);
    if (!p) return false;
    const next = structuredClone(p.widgets);
    this.#snapshot();
    if (this.data.widgets.length) this.savePreset(PREVIOUS);
    this.data.widgets = next;
    return true;
  }

  deletePreset(name) {
    this.data.presets = this.data.presets.filter((p) => p.name !== name);
    const used = new Set([this.data.widgets, ...this.data.presets.map((p) => p.widgets)].flat().map((w) => w.id));
    for (const id of Object.keys(this.data.states)) if (!used.has(id)) delete this.data.states[id];
  }

  /** The layout a new user sees: a tidy column on the main screen, a clock on the second. */
  starter() {
    const displays = this.displays();
    const main = displays.find((d) => d.primary) ?? displays[0];
    const W = 288, x = Math.floor((main.width - W - GRID * 2) / GRID) * GRID;
    const rows = [
      [['clock', W, 144]],
      [['weather', W, 192]],
      [['cpu', 136, 112], ['ram', 136, 112]],
      [['drives', W, 112]],
      [['network', W, 128]],
      [['bin', W, 80]],
    ];
    let y = GRID * 2;
    for (const row of rows) {
      if (y + row[0][2] > main.height - GRID) break;
      let cx = x;
      for (const [type, w, h] of row) {
        this.data.widgets.push(cleanWidget({ id: randomUUID(), type, display: displayRef(main), x: cx, y, w, h }));
        cx += w + GRID;
      }
      y += row[0][2] + GRID;
    }
    const second = displays.find((d) => d !== main);
    if (second) {
      const w = Math.min(480, second.width - GRID * 4);
      this.data.widgets.push(cleanWidget({
        id: randomUUID(), type: 'clock', display: displayRef(second),
        x: snap((second.width - w) / 2), y: snap(second.height * 0.15), w, h: 224, style: 'clear',
      }));
    }
  }
}
