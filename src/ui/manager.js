// The main window: widget gallery, saved layouts and settings.
import { CATALOG, GROUPS, STYLES, defaultOpts } from '../shared/catalog.js';
import { segmented, swatches, toggle } from './controls.js';
import { applyTheme, el, icon, iconButton } from './lib.js';
import { mountWidget } from './widgets/index.js';

const rc = window.rc;
const act = (name, payload) => rc.act(name, payload);
const root = document.querySelector('.manager');
const side = document.querySelector('.side');
const main = document.querySelector('.main');

const PAGES = { widgets: ['Widgets', 'grid'], layouts: ['Layouts', 'layers'], email: ['Email', 'mail'], settings: ['Settings', 'sliders'] };
const data = {};
let state, page = 'widgets', previews = [], shown = '', query = '';

// ---- Pages ------------------------------------------------------------------

const VIEW_W = 232, VIEW_H = 176;

function galleryPage() {
  const search = el('input', { type: 'search', class: 'input', placeholder: 'Search widgets', 'aria-label': 'Search widgets', value: query, oninput: () => { query = search.value; filter(); } });
  const groups = GROUPS.map((g) => {
    const tiles = Object.entries(CATALOG).filter(([, c]) => c.group === g).map(([type, c]) => {
      const w = { id: `preview-${type}`, type, opts: defaultOpts(type), style: null, accent: null };
      const p = mountWidget(w, state, data, { act: async () => '', preview: true });
      previews.push(p);
      const scale = Math.min(1, (VIEW_W - 32) / c.w, (VIEW_H - 28) / c.h);
      Object.assign(p.node.style, { width: `${c.w}px`, height: `${c.h}px` });
      p.node.style.setProperty('--scale', scale);
      const tile = el('div', { class: 'tile', role: 'button', tabindex: '0', 'aria-label': `Add ${c.name}`, onclick: () => add(type), onkeydown: (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); add(type); } } },
        el('div', { class: 'tile-view', inert: true }, p.node),
        el('div', { class: 'tile-foot' }, el('span', {}, el('b', {}, c.name), el('small', {}, c.desc)), icon('plus')));
      tile.dataset.find = `${c.name} ${c.desc} ${g}`.toLowerCase();
      return tile;
    });
    return el('section', { class: 'group' }, el('h2', {}, g), el('div', { class: 'gallery' }, tiles));
  });
  const none = el('p', { class: 'hint', hidden: true }, 'No widget matches that.');
  function filter() {
    const q = query.trim().toLowerCase();
    for (const g of groups) {
      const tiles = [...g.querySelectorAll('.tile')];
      for (const t of tiles) t.hidden = !t.dataset.find.includes(q);
      g.hidden = tiles.every((t) => t.hidden);
    }
    none.hidden = groups.some((g) => !g.hidden);
  }
  filter();
  return [el('div', { class: 'page-head' }, el('h1', {}, 'Widgets'), el('div', { class: 'search' }, icon('search'), search)), none, ...groups];
}

async function add(type) {
  const id = await act('add', { type });
  toast(`${CATALOG[type].name} added`, 'Arrange', () => act('edit', { on: true, id }));
}

function layoutsPage() {
  const name = el('input', { type: 'text', class: 'input', placeholder: 'Name this layout, like Work or Gaming', 'aria-label': 'Layout name', maxlength: '40' });
  const save = async (e) => {
    e.preventDefault();
    if (!name.value.trim()) { name.focus(); return; }
    const title = name.value.trim();
    if (await act('savePreset', { name: title })) toast(`Saved “${title}”`);
  };
  return [
    el('h1', {}, 'Layouts'),
    el('p', { class: 'hint' }, 'Save how your desktop looks now and switch back to it any time. When you switch, the current one is kept as “Previous layout”.'),
    el('form', { class: 'save-row', onsubmit: save }, name, el('button', { type: 'submit', class: 'btn primary' }, 'Save current')),
    state.presets.length ? el('div', { class: 'panel' }, state.presets.map((p) => el('div', { class: 'preset' },
      el('div', {}, el('b', {}, p.name), el('small', {}, `${p.count} ${p.count === 1 ? 'widget' : 'widgets'}`)),
      el('button', { type: 'button', class: 'btn', onclick: async () => { await act('applyPreset', { name: p.name }); toast(`Switched to “${p.name}”`, 'Undo', () => act('undo')); } }, 'Use'),
      iconButton('trash', `Delete ${p.name}`, () => act('deletePreset', { name: p.name }))))) : null,
  ].filter(Boolean);
}

const MAIL = {
  google: { name: 'Google', address: 'you@gmail.com', steps: ['Turn on 2-Step Verification for your Google account, if it is off.', 'Open Google’s app passwords page and create one named Rightcast.', 'Copy the 16 letters here.'], open: 'Open app passwords' },
  icloud: { name: 'iCloud', address: 'you@icloud.com', steps: ['Open your Apple account page and go to Sign-In and Security.', 'Choose App-Specific Passwords and create one named Rightcast.', 'Copy it here. Use your iCloud Mail address, not another Apple sign-in address.'], open: 'Open Apple account' },
};
const MAIL_ERRORS = {
  email: 'That does not look like an email address.',
  password: 'Enter the app password.',
  auth: 'The address or app password was not accepted. Your normal password does not work here, it has to be an app password.',
  network: 'Could not reach the mail server. Check your connection and try again.',
};
const draft = { provider: 'google', email: '' }; // Kept while this window is open. Never the password.

function emailPage() {
  const form = el('form', { class: 'account-form' });
  function draw() {
    const m = MAIL[draft.provider];
    const email = el('input', { type: 'text', inputmode: 'email', class: 'input', placeholder: m.address, 'aria-label': 'Email address', autocomplete: 'off', value: draft.email, oninput: () => { draft.email = email.value; } });
    const password = el('input', { type: 'password', class: 'input', placeholder: 'App password', 'aria-label': 'App password', autocomplete: 'off' });
    const error = el('p', { class: 'error', role: 'alert', hidden: true });
    const submit = el('button', { type: 'submit', class: 'btn primary' }, 'Connect');
    form.onsubmit = async (e) => {
      e.preventDefault();
      if (submit.disabled) return;
      submit.disabled = true;
      submit.textContent = 'Connecting…';
      error.hidden = true;
      const address = draft.email.trim();
      const r = await act('addAccount', { provider: draft.provider, email: address, password: password.value }).catch(() => ({ error: 'network' }));
      submit.disabled = false;
      submit.textContent = 'Connect';
      if (r.error) { error.textContent = MAIL_ERRORS[r.error]; error.hidden = false; return; }
      draft.email = '';
      shown = ''; // Adding the account redrew the page with the old address still in it.
      render();
      if (state.widgets.some((w) => w.type === 'mail')) toast(`${address} connected`); else toast(`${address} connected`, 'Add widget', () => add('mail'));
    };
    form.replaceChildren(
      el('h2', {}, 'Add an account'),
      segmented(Object.entries(MAIL).map(([k, v]) => [k, v.name]), draft.provider, (k) => { draft.provider = k; draw(); }, 'Provider'),
      el('ol', {}, m.steps.map((s) => el('li', {}, s))),
      el('button', { type: 'button', class: 'btn', onclick: () => act('passwordHelp', { provider: draft.provider }) }, m.open),
      email, password, error, submit);
  }
  draw();
  return [
    el('h1', {}, 'Email'),
    el('p', { class: 'hint' }, 'Shows your inbox in the Email widget. Rightcast only reads it and never marks anything as read. App passwords are encrypted on this PC and are only sent to Google or Apple.'),
    state.accounts.length ? el('div', { class: 'panel' }, state.accounts.map((a) => el('div', { class: 'account' }, icon('mail'),
      el('div', {}, el('b', {}, a.email), el('small', {}, MAIL[a.provider].name)),
      iconButton('trash', `Remove ${a.email}`, () => act('removeAccount', { id: a.id }))))) : null,
    form,
  ].filter(Boolean);
}

function settingsPage() {
  const s = state.settings;
  const set = (patch) => act('settings', patch);
  const setting = (title, note, control) => el('div', { class: 'setting' }, el('div', {}, title, note ? el('small', {}, note) : null), control);
  const range = (key, min, max, step, label) => el('input', { type: 'range', min: String(min), max: String(max), step: String(step), value: String(s[key]), 'aria-label': label, onchange: (e) => set({ [key]: Number(e.target.value) }) });
  return [
    el('h1', {}, 'Settings'),
    el('div', { class: 'panel' },
      setting('Theme', 'Auto follows Windows', segmented([['auto', 'Auto'], ['light', 'Light'], ['dark', 'Dark']], s.theme, (theme) => set({ theme }), 'Theme')),
      setting('Accent', '', swatches(s.accent, (accent) => set({ accent }))),
      setting('Background', 'You can change it per widget too', segmented(STYLES, s.style, (style) => set({ style }), 'Background')),
      setting('Glass opacity', '', range('opacity', 0.2, 1, 0.02, 'Glass opacity')),
      setting('Corner radius', '', range('radius', 0, 32, 2, 'Corner radius'))),
    el('div', { class: 'panel' },
      setting('Start with Windows', state.packaged ? '' : 'Available in the installed app', toggle(state.autostart, (on) => act('autostart', { on }), 'Start with Windows', !state.packaged)),
      setting('Show widgets', 'Hide them all without losing anything', toggle(!state.hidden, (on) => act('hide', { on: !on }), 'Show widgets'))),
    el('p', { class: 'hint' }, `Rightcast ${state.version}. Weather by Open-Meteo.com. Right-click any widget on the desktop to change it.`),
  ];
}

// ---- Frame ------------------------------------------------------------------

function render() {
  applyTheme(root, state.settings, state.dark);
  side.replaceChildren(el('div', { class: 'brand' }, 'Rightcast'),
    ...Object.entries(PAGES).map(([key, [name, ic]]) => el('button', { type: 'button', class: 'nav', 'aria-current': key === page ? 'page' : null, onclick: () => go(key) }, icon(ic), name)),
    el('button', { type: 'button', class: `btn${state.editing ? ' primary' : ''}`, onclick: () => act('edit', { on: !state.editing }) }, icon('move'), state.editing ? 'Done editing' : 'Edit layout'));

  // Only rebuild the page when something on it changed.
  const key = JSON.stringify([page, state.settings, state.dark, state.locale, page === 'layouts' && state.presets, page === 'email' && state.accounts, page === 'settings' && [state.autostart, state.hidden]]);
  if (key === shown) return;
  const samePage = shown && JSON.parse(shown)[0] === page;
  const scroll = samePage ? main.scrollTop : 0;
  const focus = samePage ? document.activeElement?.getAttribute('aria-label') : null;
  shown = key;
  previews.forEach((p) => p.destroy());
  previews = [];
  main.replaceChildren(...{ widgets: galleryPage, layouts: layoutsPage, email: emailPage, settings: settingsPage }[page]());
  main.scrollTop = scroll;
  if (focus) [...main.querySelectorAll('[aria-label]')].find((n) => n.getAttribute('aria-label') === focus)?.focus();
}

function go(next) {
  if (PAGES[next]) page = next;
  render();
}

let toastTimer;
function toast(text, action, fn) {
  document.querySelector('.toast')?.remove();
  clearTimeout(toastTimer);
  const node = el('div', { class: 'toast', role: 'status' }, text, action ? el('button', { type: 'button', onclick: () => { node.remove(); fn(); } }, action) : el('span'));
  root.append(node);
  toastTimer = setTimeout(() => node.remove(), 5000);
}

document.addEventListener('keydown', (e) => {
  if (e.ctrlKey && e.key.toLowerCase() === 'z' && !e.target.matches('input')) act('undo');
  if (e.ctrlKey && e.key.toLowerCase() === 'f' && page === 'widgets') main.querySelector('[type=search]')?.focus();
});

rc.on('data', (key, value) => { data[key] = value; for (const p of previews) p.feed(key, value); });
rc.on('state', (next) => { if (state) { state = next; render(); } });
rc.on('page', (p) => state && go(p));

const first = await act('ready');
state = first.state;
Object.assign(data, first.data);
go(location.hash.slice(1));
