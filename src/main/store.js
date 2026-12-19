// Loads, repairs and saves the config file. Widget contents (notes, to-dos) live in
// `states`, apart from the layout, so switching layouts never rolls back what you wrote.
import fs from 'node:fs';
import path from 'node:path';
import { CATALOG, DEFAULT_SETTINGS, STYLES, defaultOpts } from '../shared/catalog.js';

const num = (v, def, lo, hi) => (Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : def);
const isColor = (v) => typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v);
const isStyle = (v) => STYLES.some(([k]) => k === v);
const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

export function cleanSettings(s) {
  s = isObj(s) ? s : {};
  const d = DEFAULT_SETTINGS;
  return {
    theme: ['auto', 'light', 'dark'].includes(s.theme) ? s.theme : d.theme,
    accent: isColor(s.accent) ? s.accent : d.accent,
    style: isStyle(s.style) ? s.style : d.style,
    opacity: num(s.opacity, d.opacity, 0.2, 1),
    radius: num(s.radius, d.radius, 0, 32),
  };
}

export function cleanOpts(type, opts) {
  const out = defaultOpts(type);
  if (!isObj(opts)) return out;
  for (const o of CATALOG[type].options) {
    const v = opts[o.key];
    if (v === undefined) continue;
    const ok = {
      select: () => o.choices.some(([k]) => k === v),
      toggle: () => typeof v === 'boolean',
      text: () => typeof v === 'string',
      datetime: () => typeof v === 'string',
      drive: () => typeof v === 'string',
      account: () => typeof v === 'string',
      zones: () => Array.isArray(v) && v.every((z) => typeof z === 'string'),
      photos: () => Array.isArray(v) && v.every((z) => typeof z === 'string'),
      apps: () => Array.isArray(v) && v.every((a) => isObj(a) && typeof a.path === 'string' && typeof a.name === 'string'),
      city: () => v === null || (isObj(v) && typeof v.name === 'string' && Number.isFinite(v.lat) && Number.isFinite(v.lon)),
    }[o.type]();
    if (ok) out[o.key] = v;
  }
  return out;
}

export function cleanWidget(w) {
  if (!isObj(w) || typeof w.id !== 'string' || !Object.hasOwn(CATALOG, w.type)) return null;
  const c = CATALOG[w.type];
  return {
    id: w.id,
    type: w.type,
    display: isObj(w.display) ? w.display : null,
    x: num(w.x, 32, -1e5, 1e5),
    y: num(w.y, 32, -1e5, 1e5),
    w: num(w.w, c.w, c.min[0], 4000),
    h: num(w.h, c.h, c.min[1], 4000),
    style: isStyle(w.style) ? w.style : null,
    accent: isColor(w.accent) ? w.accent : null,
    opts: cleanOpts(w.type, w.opts),
  };
}

const cleanWidgets = (list) => {
  const seen = new Set();
  return (Array.isArray(list) ? list : []).map(cleanWidget)
    .filter((w) => w && !seen.has(w.id) && seen.add(w.id));
};

export function cleanConfig(raw) {
  raw = isObj(raw) ? raw : {};
  return {
    version: 1,
    settings: cleanSettings(raw.settings),
    widgets: cleanWidgets(raw.widgets),
    states: Object.fromEntries(Object.entries(isObj(raw.states) ? raw.states : {}).filter(([, v]) => isObj(v))),
    presets: (Array.isArray(raw.presets) ? raw.presets : [])
      .filter((p) => isObj(p) && typeof p.name === 'string' && p.name)
      .map((p) => ({ name: p.name, widgets: cleanWidgets(p.widgets) })),
  };
}

export class Store {
  #file; #timer = null;

  constructor(dir) {
    this.#file = path.join(dir, 'config.json');
    this.isNew = true;
    this.data = cleanConfig({});
    for (const f of [this.#file, `${this.#file}.bak`]) {
      let text;
      try { text = fs.readFileSync(f, 'utf8'); } catch { continue; }
      try {
        this.data = cleanConfig(JSON.parse(text));
        this.isNew = false;
        break;
      } catch {
        // Keep the damaged file for inspection, then try the backup.
        try { fs.copyFileSync(f, `${f}.broken`); } catch { /* best effort */ }
      }
    }
  }

  save() {
    clearTimeout(this.#timer);
    this.#timer = setTimeout(() => this.flush(), 300);
  }

  flush() {
    clearTimeout(this.#timer);
    const tmp = `${this.#file}.tmp`;
    try {
      fs.mkdirSync(path.dirname(this.#file), { recursive: true });
      fs.writeFileSync(tmp, JSON.stringify(this.data, null, 2));
      fs.renameSync(tmp, this.#file);
      fs.copyFileSync(this.#file, `${this.#file}.bak`);
    } catch (e) {
      console.error('Could not save config:', e);
    }
  }
}
