// Runs the small PowerShell helper that can see Windows' media controls.
import { spawn } from 'node:child_process';
import path from 'node:path';
import readline from 'node:readline';

const SCRIPT = path.join(import.meta.dirname, 'media.ps1');
const POWERSHELL = path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');

export class Media {
  #proc = null; #emit; #wanted = false; #fails = 0;
  latest = { active: false };

  constructor(emit) { this.#emit = emit; }

  setNeeded(on) {
    if (on === this.#wanted) return;
    this.#wanted = on;
    if (on) { this.#fails = 0; this.#start(); } else this.#stop();
  }

  send(cmd) {
    if (['toggle', 'next', 'prev'].includes(cmd)) this.#proc?.stdin.write(`${cmd}\n`);
  }

  #start() {
    if (this.#proc) return;
    const p = spawn(POWERSHELL, ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', SCRIPT], { windowsHide: true });
    this.#proc = p;
    p.stdin.on('error', () => {});
    p.stderr.on('data', (d) => console.error('Media helper:', String(d).trim()));
    p.on('error', (e) => console.error('Media helper:', e.message));
    readline.createInterface({ input: p.stdout }).on('line', (line) => {
      if (p !== this.#proc) return;
      try {
        this.latest = JSON.parse(line);
        this.#fails = 0;
        this.#emit(this.latest);
      } catch { /* not ours */ }
    });
    p.on('close', () => {
      if (p !== this.#proc) return;
      this.#proc = null;
      // Restart after a crash, but give up if it cannot run at all.
      if (this.#wanted && ++this.#fails <= 5) setTimeout(() => this.#wanted && this.#start(), 2000 * this.#fails);
    });
  }

  #stop() {
    const p = this.#proc;
    this.#proc = null;
    p?.stdin.end();
  }
}
