import { applyTheme, el } from '../lib.js';
import * as everyday from './everyday.js';
import * as system from './system.js';
import * as time from './time.js';

export const WIDGETS = { ...system, ...time, ...everyday };

/**
 * Builds one widget. `w` is the saved widget, `state` the app state, `data` the
 * latest value of every live source. Returns handles to feed and remove it.
 */
export function mountWidget(w, state, data, { act, preview = false }) {
  const s = state.settings;
  const body = el('div', { class: 'w-body' });
  const node = el('div', { class: `w w-${w.type}`, 'data-style': w.style ?? s.style, 'data-id': w.id }, body);
  applyTheme(node, { ...s, accent: w.accent ?? s.accent }, state.dark);

  const timers = new Set();
  /** Runs now, then on every whole second/minute, so all clocks turn together. */
  const every = (ms, fn) => {
    let t;
    const next = () => { t = setTimeout(() => { timers.delete(t); run(); }, ms - (Date.now() % ms) + 5); timers.add(t); };
    const run = () => { fn(new Date()); next(); };
    run();
  };

  let inst = {};
  try {
    inst = WIDGETS[w.type](body, {
      id: w.id, opts: w.opts, state: state.states[w.id] ?? {}, accounts: state.accounts, locale: state.locale, preview, act, every,
      save: (v) => { if (!preview) { state.states[w.id] = v; act('saveState', { id: w.id, state: v }); } },
    }) ?? {};
  } catch (e) {
    console.error(`Widget ${w.type} failed:`, e);
    body.replaceChildren(el('span', { class: 'empty' }, 'This widget could not load'));
  }
  const feed = (key, value) => inst.data?.[key]?.(value);
  for (const [k, v] of Object.entries(data)) feed(k, v);
  return {
    node, feed,
    state: (v) => inst.state?.(v),
    destroy() { inst.destroy?.(); timers.forEach(clearTimeout); node.remove(); },
  };
}
