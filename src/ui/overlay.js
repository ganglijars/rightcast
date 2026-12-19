// The widgets on one screen. Normally just shows them; in edit mode it also lets
// you select, drag, resize and adjust them.
import { CATALOG } from '../shared/catalog.js';
import { GRID, clampRect, snap } from '../shared/layout.js';
import { inspector } from './controls.js';
import { applyTheme, el, icon } from './lib.js';
import { mountWidget } from './widgets/index.js';

const rc = window.rc;
const act = (name, payload) => rc.act(name, payload);
const root = document.querySelector('.overlay');
const stage = document.getElementById('stage');
const ghost = document.getElementById('ghost');
const chrome = document.getElementById('chrome');

const hosts = new Map(); // widget id -> {key, widget, node, feed, state, destroy}
const data = {};
let state = null, drag = null, panel = null, panelKey = '';

const display = () => state.displays.find((d) => d.id === state.me);
const mine = () => state.widgets.filter((w) => w.displayId === state.me);

// ---- Rendering --------------------------------------------------------------

const setRect = (node, r) => Object.assign(node.style, { left: `${r.x}px`, top: `${r.y}px`, width: `${r.w}px`, height: `${r.h}px` });

/** Everything that requires building the widget again, as opposed to moving it. */
const mountKey = (w) => JSON.stringify([w.type, w.opts, w.style, w.accent, state.settings, state.dark, state.locale, w.type === 'mail' && state.accounts]);

function render() {
  if (!state.me) return; // This screen was just unplugged.
  applyTheme(root, state.settings, state.dark);
  root.classList.toggle('editing', state.editing);
  if (!state.editing && drag) endDrag(false);

  const widgets = mine(), ids = new Set(widgets.map((w) => w.id));
  for (const [id, h] of hosts) if (!ids.has(id)) { h.destroy(); hosts.delete(id); }
  for (const w of widgets) {
    const key = mountKey(w);
    let h = hosts.get(w.id);
    if (!h || h.key !== key) {
      h?.destroy(); // First, so unsaved text is saved before the new one reads it.
      h = { key, ...mountWidget(w, state, data, { act }) };
      h.node.append(el('div', { class: 'handle', title: 'Resize' }));
      hosts.set(w.id, h);
      stage.append(h.node);
    }
    h.widget = w;
    h.node.classList.toggle('selected', state.editing && state.selected === w.id);
    if (drag?.id !== w.id) setRect(h.node, w);
  }
  renderChrome();
}

function renderChrome() {
  if (!state.editing) {
    chrome.replaceChildren();
    panel = null;
    panelKey = '';
    return;
  }
  if (!chrome.firstChild) {
    chrome.append(el('div', { class: 'toolbar' },
      el('button', { type: 'button', class: 'btn', onclick: () => act('openManager', { page: 'widgets' }) }, icon('plus'), 'Add widget'),
      el('p', {}, 'Drag to move. Click a widget to change it.'),
      el('button', { type: 'button', class: 'btn', id: 'undo', title: 'Ctrl+Z', onclick: () => act('undo') }, 'Undo'),
      el('button', { type: 'button', class: 'btn primary', title: 'Esc', onclick: () => act('edit', { on: false }) }, 'Done')));
  }
  document.getElementById('undo').disabled = !state.canUndo;

  const w = mine().find((v) => v.id === state.selected);
  const key = w ? JSON.stringify([w, state.settings, state.dark, state.displays.length, state.accounts, data.drives?.drives.map((d) => d.letter)]) : '';
  if (key !== panelKey) {
    // Rebuilding the panel must not interrupt someone typing in it.
    const focus = panel?.contains(document.activeElement) ? document.activeElement : null;
    const typing = focus?.dataset.key && focus.type === 'text' && panel.dataset.id === w?.id ? focus : null;
    const scroll = panel?.scrollTop ?? 0;
    if (!(typing && onlyTextChanged(w))) {
      panel?.remove();
      panel = w ? inspector(w, state, data, act) : null;
      if (panel) {
        panel.dataset.id = w.id;
        chrome.append(panel);
        panel.scrollTop = scroll;
      }
    }
    panelKey = key;
  }
  if (panel && w) placePanel(w);
}

let lastShown = null;
function onlyTextChanged(w) {
  const strip = (v) => JSON.stringify({ ...v, opts: Object.fromEntries(CATALOG[v.type].options.filter((o) => o.type !== 'text').map((o) => [o.key, v.opts[o.key]])) });
  return lastShown?.id === w.id && strip(lastShown) === strip(w);
}

function placePanel(w) {
  lastShown = w;
  const { width, height } = display();
  const pw = panel.offsetWidth, ph = panel.offsetHeight, gap = 20;
  const right = w.x + w.w + gap;
  const x = right + pw <= width - 8 ? right : w.x - gap - pw >= 8 ? w.x - gap - pw : Math.max(8, Math.min(width - pw - 8, w.x));
  // On a narrow screen there may be no room beside the widget, so go below or above it.
  const beside = x === right || x === w.x - gap - pw;
  const y = beside ? w.y : w.y + w.h + gap + ph <= height ? w.y + w.h + gap : w.y - gap - ph;
  panel.style.left = `${x}px`;
  panel.style.top = `${Math.max(8, Math.min(height - ph - 8, y))}px`;
}

// ---- Editing with the mouse -------------------------------------------------

root.addEventListener('pointerdown', (e) => {
  if (!state?.editing || e.button !== 0) return;
  const node = e.target.closest('.w');
  if (!node) {
    if (!e.target.closest('#chrome')) act('select', { id: null });
    return;
  }
  e.preventDefault();
  document.activeElement?.blur();
  const { widget } = hosts.get(node.dataset.id);
  if (state.selected !== widget.id) act('select', { id: widget.id });
  drag = { id: widget.id, node, from: widget, sx: e.clientX, sy: e.clientY, resize: Boolean(e.target.closest('.handle')), rect: null, pointer: e.pointerId, away: false };
  root.setPointerCapture(e.pointerId);
});

root.addEventListener('pointermove', (e) => {
  if (!drag) return;
  const dx = e.clientX - drag.sx, dy = e.clientY - drag.sy, { from, node } = drag;
  if (!drag.rect && Math.hypot(dx, dy) < 4) return;
  node.classList.add('dragging');
  const me = display();
  if (drag.resize) {
    const [minW, minH] = CATALOG[from.type].min;
    const w = Math.max(minW, snap(from.w + dx)), h = Math.max(minH, snap(from.h + dy));
    drag.rect = { x: from.x, y: from.y, w: Math.min(w, me.width - from.x), h: Math.min(h, me.height - from.y), displayId: me.id };
    setRect(node, drag.rect);
    return;
  }
  const raw = { x: from.x + dx, y: from.y + dy, w: from.w, h: from.h };
  const px = me.x + e.clientX, py = me.y + e.clientY;
  const over = state.displays.find((d) => px >= d.x && px < d.x + d.width && py >= d.y && py < d.y + d.height) ?? me;
  if (over.id !== me.id) {
    const there = clampRect({ ...raw, x: snap(raw.x + me.x - over.x), y: snap(raw.y + me.y - over.y) }, over);
    drag.rect = { ...there, displayId: over.id };
    drag.away = true;
    act('ghost', drag.rect);
    setRect(node, raw);
  } else {
    if (drag.away) { drag.away = false; act('ghost', null); }
    drag.rect = { ...clampRect({ ...raw, x: snap(raw.x), y: snap(raw.y) }, me), displayId: me.id };
    setRect(node, drag.rect);
  }
});

function endDrag(keep) {
  if (!drag) return;
  const { id, node, rect, away, from, pointer } = drag;
  drag = null;
  if (root.hasPointerCapture(pointer)) root.releasePointerCapture(pointer);
  node.classList.remove('dragging');
  if (away) act('ghost', null);
  if (keep && rect) act('place', { id, ...rect }); else setRect(node, from);
}
root.addEventListener('pointerup', () => endDrag(true));
root.addEventListener('pointercancel', () => endDrag(false));

// Right-click a widget any time to change it.
root.addEventListener('contextmenu', (e) => {
  e.preventDefault();
  const id = e.target.closest('.w')?.dataset.id;
  if (id) act(state.editing ? 'select' : 'edit', { on: true, id });
});

document.addEventListener('keydown', (e) => {
  if (!state?.editing) { if (e.key === 'Escape') document.activeElement?.blur(); return; }
  if (e.key === 'Escape') {
    if (drag) endDrag(false); else act('edit', { on: false });
    return;
  }
  if (e.target.matches('input, select, textarea')) return;
  if (e.ctrlKey && e.key.toLowerCase() === 'z') { e.preventDefault(); act('undo'); return; }
  const w = mine().find((v) => v.id === state.selected);
  if (!w) return;
  if (e.key === 'Delete') act('remove', { id: w.id });
  const step = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
  if (step) {
    e.preventDefault();
    act('place', { ...w, x: w.x + step[0] * GRID, y: w.y + step[1] * GRID });
  }
});

// ---- Typing in widgets ------------------------------------------------------

// The window refuses focus so that clicks never disturb other apps. A text field
// has to ask for it first.
const typable = 'textarea, input';
stage.addEventListener('pointerdown', async (e) => {
  const field = !state.editing && e.target.closest(typable);
  if (!field) { if (!state.editing) document.activeElement?.blur(); return; }
  await act('typing', { on: true });
  field.focus();
});
window.addEventListener('blur', () => {
  if (document.activeElement?.matches(typable)) document.activeElement.blur();
  if (state && !state.editing) act('typing', { on: false });
});

// ---- Messages ---------------------------------------------------------------

rc.on('data', (key, value) => {
  data[key] = value;
  for (const h of hosts.values()) h.feed(key, value);
});
rc.on('widgetState', (id, value) => {
  if (state) state.states[id] = value;
  hosts.get(id)?.state(value);
});
rc.on('ghost', (g) => {
  ghost.hidden = !g || g.displayId !== state?.me;
  if (!ghost.hidden) setRect(ghost, g);
});
rc.on('state', (next) => { if (state) { state = next; render(); } });

const first = await act('ready');
state = first.state;
Object.assign(data, first.data);
render();
