// Form controls used by the inspector and the settings page.
import { ACCENTS, CATALOG, STYLES } from '../shared/catalog.js';
import { GRID, snap } from '../shared/layout.js';
import { el, iconButton } from './lib.js';
import { cityName } from './widgets/time.js';

export const segmented = (choices, value, onpick, label) => el('div', { class: 'seg', role: 'group', 'aria-label': label },
  choices.map(([k, name]) => el('button', { type: 'button', 'aria-pressed': String(k === value), onclick: () => onpick(k) }, name)));

export const toggle = (on, onchange, label, disabled = false) => el('button', {
  type: 'button', class: 'switch', role: 'switch', 'aria-checked': String(on), 'aria-label': label, disabled, onclick: () => onchange(!on),
});

export function swatches(value, onpick, { auto = false } = {}) {
  const custom = value && !ACCENTS.includes(value);
  return el('div', { class: 'swatches', role: 'group', 'aria-label': 'Accent color' },
    auto ? el('button', { type: 'button', class: 'swatch auto', title: 'Same as the rest', 'aria-label': 'Same as the rest', 'aria-pressed': String(!value), onclick: () => onpick(null) }) : null,
    ACCENTS.map((c) => el('button', { type: 'button', class: 'swatch', title: c, 'aria-label': `Color ${c}`, style: { '--c': c }, 'aria-pressed': String(c === value), onclick: () => onpick(c) })),
    el('label', { class: 'swatch custom', title: 'Pick any color', style: { '--c': custom ? value : 'transparent' }, 'aria-pressed': String(Boolean(custom)) },
      el('input', { type: 'color', value: value ?? ACCENTS[0], 'aria-label': 'Pick any color', onchange: (e) => onpick(e.target.value) })));
}

const field = (label, ...control) => el('div', { class: 'field' }, el('span', {}, label), ...control);
const fieldRow = (label, control) => el('div', { class: 'field-row' }, el('span', {}, label), control);
const textInput = (attrs) => el('input', { type: 'text', class: 'input', ...attrs });
const chips = (items, remove) => (items.length ? el('div', { class: 'chips' }, items.map((name, i) => el('span', { class: 'chip', title: name }, el('span', {}, name), iconButton('x', `Remove ${name}`, () => remove(i))))) : null);

function cityField(o, value, set, act) {
  const results = el('div', { class: 'results', hidden: true });
  let timer, latest = 0;
  const show = (...kids) => { results.hidden = !kids.length; results.replaceChildren(...kids); };
  const input = textInput({ value: value?.name ?? '', placeholder: 'Search for a city', 'aria-label': o.label, 'data-key': o.key, oninput: () => {
    clearTimeout(timer);
    const q = input.value.trim(), mine = ++latest;
    if (q.length < 2) { show(); return; }
    timer = setTimeout(async () => {
      let found;
      try { found = await act('searchCity', { q }); } catch { if (mine === latest) show(el('p', {}, 'Search needs an internet connection')); return; }
      if (mine !== latest) return;
      show(...(found.length ? found.map((c) => el('button', { type: 'button', onclick: () => set(c) }, c.name, el('small', {}, c.region))) : [el('p', {}, 'No city with that name')]));
    }, 300);
  } });
  return field(o.label, input, results);
}

const ZONES = Intl.supportedValuesOf('timeZone');

/** One control per option in the catalog. `set` receives the new value. */
function control(o, value, set, { act, data, state }) {
  switch (o.type) {
    case 'toggle': return fieldRow(o.label, toggle(value, set, o.label));
    case 'select': return field(o.label, segmented(o.choices, value, set, o.label));
    case 'text': return field(o.label, textInput({ value, placeholder: o.placeholder ?? '', maxlength: '300', 'aria-label': o.label, 'data-key': o.key, oninput: (e) => set(e.target.value) }));
    case 'datetime': return field(o.label, textInput({ type: 'datetime-local', value, 'aria-label': o.label, 'data-key': o.key, onchange: (e) => set(e.target.value) }));
    case 'drive': {
      const letters = new Set([...(data.drives?.drives ?? []).map((d) => d.letter), ...(value === 'all' ? [] : [value])]);
      return field(o.label, segmented([['all', 'All'], ...[...letters].sort().map((l) => [l, l])], value, set, o.label));
    }
    case 'account': {
      const names = [['all', 'All accounts'], ...state.accounts.map((a) => [a.id, a.email])];
      const pick = el('select', { class: 'input', 'aria-label': o.label, onchange: () => set(pick.value) }, names.map(([k, name]) => el('option', { value: k }, name)));
      pick.value = names.some(([k]) => k === value) ? value : 'all';
      return field(o.label, pick, el('button', { type: 'button', class: 'btn', onclick: () => act('openManager', { page: 'email' }) }, state.accounts.length ? 'Manage accounts…' : 'Add an account…'));
    }
    case 'city': return cityField(o, value, set, act);
    case 'zones': {
      const pick = el('select', { class: 'input', 'aria-label': 'Add a city', onchange: () => pick.value && set([...value, pick.value]) },
        el('option', { value: '' }, 'Add a city…'),
        ZONES.filter((z) => z.includes('/') && !z.startsWith('Etc/') && !value.includes(z))
          .sort((a, b) => cityName(a).localeCompare(cityName(b)))
          .map((z) => el('option', { value: z }, `${cityName(z)} (${z.split('/')[0]})`)));
      return field(o.label, ...[chips(value.map(cityName), (i) => set(value.filter((_, n) => n !== i))), pick].filter(Boolean));
    }
    case 'apps':
    case 'photos': {
      const names = value.map((v) => v.name ?? v.split(/[\\/]/).at(-1));
      const add = el('button', { type: 'button', class: 'btn', onclick: async () => {
        const files = await act('pickFiles', { kind: o.type });
        if (files.length) set([...value, ...files]);
      } }, o.type === 'apps' ? 'Add apps…' : 'Add pictures…');
      return field(o.label, ...[chips(names, (i) => set(value.filter((_, n) => n !== i))), add].filter(Boolean));
    }
    default: throw new Error(`Unknown option type ${o.type}`);
  }
}

/** The panel beside a selected widget. */
export function inspector(w, state, data, act) {
  const c = CATALOG[w.type];
  const sizes = [['s', 'Small', 0], ['m', 'Medium', 1], ['l', 'Large', 1.5]].map(([k, name, f]) => [k, name,
    f ? snap(c.w * f) : Math.max(c.min[0], snap(c.w * 0.75)), f ? snap(c.h * f) : Math.max(c.min[1], snap(c.h * 0.75))]);
  const size = sizes.find(([, , W, H]) => W === w.w && H === w.h)?.[0];
  return el('aside', { class: 'inspector', 'aria-label': `${c.name} settings` },
    el('header', {}, el('h2', {}, c.name), iconButton('x', 'Close', () => act('select', { id: null }))),
    c.options.map((o) => control(o, w.opts[o.key], (v) => act('update', { id: w.id, opts: { [o.key]: v } }), { act, data, state })),
    field('Size', segmented(sizes, size, (k) => {
      const [, , W, H] = sizes.find((s) => s[0] === k);
      act('place', { id: w.id, x: w.x, y: w.y, w: W, h: H, displayId: w.displayId });
    }, 'Size')),
    field('Background', segmented([['', 'Auto'], ...STYLES], w.style ?? '', (v) => act('update', { id: w.id, style: v || null }), 'Background')),
    field('Accent', swatches(w.accent, (v) => act('update', { id: w.id, accent: v }), { auto: true })),
    el('footer', {},
      el('button', { type: 'button', class: 'btn', onclick: () => act('duplicate', { id: w.id }) }, 'Duplicate'),
      state.displays.length > 1 ? el('button', { type: 'button', class: 'btn', onclick: () => act('nextDisplay', { id: w.id }) }, 'Other screen') : null,
      el('button', { type: 'button', class: 'btn', onclick: () => act('remove', { id: w.id }) }, 'Remove')));
}

export { GRID };
