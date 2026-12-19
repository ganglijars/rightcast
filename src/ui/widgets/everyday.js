import { el, icon, iconButton, svg } from '../lib.js';

// ---- Weather ----------------------------------------------------------------

const SUN = 'M12 8a4 4 0 100 8 4 4 0 000-8zM12 2.500v2M12 19.500v2M2.500 12h2M19.500 12h2M5.300 5.300l1.400 1.400M17.300 17.300l1.400 1.400M18.700 5.300l-1.400 1.400M6.700 17.300l-1.400 1.400';
const MOON = 'M19.500 14.500A8 8 0 119.500 4.500a6.500 6.500 0 0010 10z';
const CLOUD = 'M7 18.500a4 4 0 01-.4-7.980 5.500 5.500 0 0110.700-.9A4.500 4.500 0 0116.500 18.500z';
const HIGH_CLOUD = 'M7 15a3.600 3.600 0 01-.3-7.180 5.200 5.200 0 0110-.8A4 4 0 0116.500 15z';
const PARTLY = 'M8.500 19.500a3.500 3.500 0 01-.3-6.980 4.800 4.800 0 019.300-.7 3.850 3.850 0 01-.5 7.680zM5.200 11A4 4 0 0112 7M9.500 2.500v1.500M3 9H1.500M4.300 4l1.100 1.100M14.700 4l-1.100 1.100';
const SKY = {
  clear: [SUN], night: [MOON], partly: [PARTLY], cloud: [CLOUD],
  fog: [HIGH_CLOUD, 'M5 18.500h14M8 21.500h8'],
  rain: [HIGH_CLOUD, 'M8.500 18l-1 3M12.500 18l-1 3M16.500 18l-1 3'],
  snow: [HIGH_CLOUD, 'M8 18.500h.01M12 18.500h.01M16 18.500h.01M10 21.500h.01M14 21.500h.01'],
  storm: [HIGH_CLOUD, 'M12.500 15.500l-2.500 3.500h4l-2.500 3.500'],
};

/** WMO weather code -> [words, icon]. */
export function sky(code, day = true) {
  if (code === 0) return ['Clear', day ? 'clear' : 'night'];
  if (code === 1) return ['Mostly clear', day ? 'partly' : 'night'];
  if (code === 2) return ['Partly cloudy', day ? 'partly' : 'cloud'];
  if (code === 3) return ['Overcast', 'cloud'];
  if (code === 45 || code === 48) return ['Fog', 'fog'];
  if (code >= 51 && code <= 57) return ['Drizzle', 'rain'];
  if (code === 66 || code === 67) return ['Freezing rain', 'rain'];
  if (code >= 61 && code <= 65) return ['Rain', 'rain'];
  if (code >= 71 && code <= 77) return ['Snow', 'snow'];
  if (code >= 80 && code <= 82) return ['Showers', 'rain'];
  if (code === 85 || code === 86) return ['Snow showers', 'snow'];
  if (code >= 95) return ['Thunderstorm', 'storm'];
  return ['–', 'cloud'];
}
const skyIcon = (name) => svg('svg', { viewBox: '0 0 24 24', class: 'icon sky', 'aria-hidden': 'true' }, ...SKY[name].map((d) => svg('path', { d })));

const SAMPLE_CITY = { name: 'Your city', lat: 0, lon: 0 };
const sampleWeather = () => ({
  ok: true, temp: 18, feels: 17, code: 2, day: true, wind: 9, humidity: 54,
  days: [[2, 19, 11], [0, 22, 12], [1, 23, 13], [61, 17, 11], [3, 16, 9], [0, 20, 10]].map(([code, max, min], i) => ({ code, max, min, date: new Date(Date.now() + i * 864e5).toLocaleDateString('en-CA') })),
});

export function weather(node, { opts, locale, preview, act, id }) {
  const city = opts.city ?? (preview ? SAMPLE_CITY : null);
  node.classList.add('weather');
  if (!city) {
    node.append(el('button', { class: 'setup', type: 'button', onclick: () => act('edit', { on: true, id }) }, skyIcon('partly'), 'Choose your city'));
    return {};
  }
  const deg = (c) => `${Math.round(opts.unit === 'f' ? c * 1.8 + 32 : c)}°`;
  const wind = (kmh) => (opts.unit === 'f' ? `${Math.round(kmh / 1.609)} mph` : `${Math.round(kmh)} km/h`);
  const weekday = new Intl.DateTimeFormat(locale, { weekday: 'short' });

  function draw(w) {
    if (!w?.ok) {
      node.replaceChildren(el('span', { class: 'label' }, city.name), el('span', { class: 'empty' }, w?.error ? 'No connection' : 'Loading…'));
      return;
    }
    const [words, name] = sky(w.code, w.day);
    node.replaceChildren(
      el('div', { class: 'wx-now' },
        el('div', {}, el('span', { class: 'label' }, city.name), el('div', { class: 'wx-temp' }, deg(w.temp))),
        skyIcon(name)),
      el('div', { class: 'wx-words' }, el('span', {}, words), el('span', { class: 'note' }, `Feels ${deg(w.feels)}`), el('span', { class: 'note wx-wind' }, wind(w.wind))),
      ...(opts.days ? [el('div', { class: 'wx-days' }, w.days.slice(1, 6).map((d) => {
        const [title, dayIcon] = sky(d.code);
        return el('div', { class: 'wx-day', title },
          el('span', { class: 'note' }, weekday.format(new Date(`${d.date}T12:00`))), skyIcon(dayIcon),
          el('span', {}, deg(d.max)), el('span', { class: 'note wx-min' }, deg(d.min)));
      }))] : []));
  }
  draw(preview && !opts.city ? sampleWeather() : null);
  if (preview && !opts.city) return {};
  return { data: { weather: (all) => { const w = all[`${city.lat},${city.lon}`]; if (w) draw(w); } } };
}

// ---- Now playing ------------------------------------------------------------

export function media(node, { preview, act, every }) {
  let d = { active: false }, cover = null;
  const art = el('div', { class: 'art' }, icon('note'));
  const title = el('div', { class: 'media-title' }), artist = el('div', { class: 'media-artist' });
  const fill = el('i'), line = el('div', { class: 'bar' }, fill);
  const send = (cmd) => () => act('media', { cmd });
  const toggle = iconButton('play', 'Play', send('toggle'), 'round');
  const buttons = el('div', { class: 'media-buttons' }, iconButton('prev', 'Previous', send('prev'), 'round'), toggle, iconButton('next', 'Next', send('next'), 'round'));
  node.classList.add('media');
  node.append(art, el('div', { class: 'media-body' }, el('div', {}, title, artist), buttons, line));

  const progress = () => {
    const ok = d.active && d.duration > 0;
    line.hidden = !ok;
    if (!ok) return;
    const now = d.position + (d.playing ? Math.max(0, Date.now() - d.at) / 1000 : 0);
    fill.style.width = `${Math.min(100, (100 * now) / d.duration)}%`;
  };
  function draw(next) {
    d = next;
    title.textContent = d.active ? d.title || 'Unknown title' : 'Nothing playing';
    artist.textContent = d.active ? d.artist ?? '' : 'Play something to see it here';
    if ((d.thumb ?? null) !== cover) {
      cover = d.thumb ?? null;
      art.replaceChildren(cover ? el('img', { src: cover, alt: '' }) : icon('note'));
    }
    buttons.classList.toggle('off', !d.active);
    for (const b of buttons.children) b.disabled = !d.active;
    toggle.title = d.playing ? 'Pause' : 'Play';
    toggle.setAttribute('aria-label', toggle.title);
    toggle.replaceChildren(icon(d.playing ? 'pause' : 'play'));
    progress();
  }
  draw(d);
  if (!preview) every(1000, progress);
  return { data: { media: draw } };
}

// ---- Notes and to-do --------------------------------------------------------

/** Saves shortly after the last change, and right away when the widget goes. */
function saver(save) {
  let timer = null, last;
  const flush = () => { if (timer) { clearTimeout(timer); timer = null; save(last); } };
  return { later(value) { last = value; clearTimeout(timer); timer = setTimeout(flush, 400); }, flush };
}

export function notes(node, { opts, state, save }) {
  const s = saver(save);
  const area = el('textarea', { class: 'note-area', placeholder: 'Write something…', 'aria-label': opts.title || 'Notes', oninput: () => s.later({ text: area.value }), onblur: s.flush });
  area.value = state.text ?? '';
  node.classList.add('notes');
  node.append(el('span', { class: 'label' }, opts.title || 'Notes'), area);
  return { state(next) { if (document.activeElement !== area) area.value = next.text ?? ''; }, destroy: s.flush };
}

export function todo(node, { opts, state, save, preview }) {
  let items = state.items ?? (preview ? [{ text: 'Water the plants', done: true }, { text: 'Book dentist', done: false }, { text: 'Call mum', done: false }] : []);
  const list = el('div', { class: 'todo-list' }), left = el('span', { class: 'note' });
  const input = el('input', { class: 'todo-add', type: 'text', placeholder: 'Add a task', 'aria-label': 'Add a task', maxlength: '200', onkeydown: (e) => {
    const text = input.value.trim();
    if (e.key !== 'Enter' || !text) return;
    input.value = '';
    set([...items, { text, done: false }]);
    list.scrollTop = list.scrollHeight;
  } });
  node.classList.add('todo');
  node.append(el('div', { class: 'row' }, el('span', { class: 'label' }, opts.title || 'To-do'), left), list, input);

  function set(next) { items = next; save({ items }); draw(); }
  function draw() {
    const open = items.filter((i) => !i.done).length;
    left.textContent = items.length ? (open ? `${open} left` : 'All done') : '';
    list.replaceChildren(...items.map((item, i) => el('div', { class: `todo-item${item.done ? ' done' : ''}` },
      el('button', { class: 'todo-check', type: 'button', role: 'checkbox', 'aria-checked': String(item.done), 'aria-label': item.text, onclick: () => set(items.map((v, n) => (n === i ? { ...v, done: !v.done } : v))) }, icon('check')),
      el('span', { class: 'todo-text' }, item.text),
      iconButton('x', 'Delete', () => set(items.filter((_, n) => n !== i)), 'todo-del'))));
  }
  draw();
  return { state(next) { items = next.items ?? []; draw(); } };
}

// ---- Shortcuts, photo, quote ------------------------------------------------

const icons = new Map(); // path -> promise of a data URL

export function shortcuts(node, { opts, preview, act, id }) {
  node.classList.add('shortcuts');
  if (!opts.apps.length) {
    node.append(preview
      ? el('div', { class: 'apps' }, ['play', 'image', 'note', 'grid'].map((n) => el('span', { class: 'app' }, el('span', { class: 'app-fake' }, icon(n)))))
      : el('button', { class: 'setup', type: 'button', onclick: () => act('edit', { on: true, id }) }, icon('plus'), 'Add your apps'));
    return {};
  }
  node.append(el('div', { class: `apps${opts.labels ? ' labels' : ''}` }, opts.apps.map((a, index) => {
    const img = el('img', { alt: '', draggable: 'false' });
    if (!icons.has(a.path)) icons.set(a.path, act('appIcon', { path: a.path }));
    icons.get(a.path).then((src) => { img.src = src; }, () => icons.delete(a.path));
    return el('button', { class: 'app', type: 'button', title: a.name, 'aria-label': a.name, onclick: () => act('launch', { id, index }) }, img, opts.labels ? el('span', { class: 'app-name' }, a.name) : null);
  })));
  return {};
}

export function photo(node, { opts, preview, act, id, every }) {
  node.classList.add('photo');
  const { files } = opts;
  if (!files.length) {
    node.append(preview ? el('div', { class: 'photo-fake' }, icon('image')) : el('button', { class: 'setup', type: 'button', onclick: () => act('edit', { on: true, id }) }, icon('image'), 'Choose pictures'));
    return {};
  }
  let shown = -1;
  const show = () => {
    const n = Math.floor(Date.now() / 1000 / Number(opts.every)) % files.length;
    if (n === shown) return;
    shown = n;
    const img = el('img', { alt: '', draggable: 'false' });
    img.onload = () => {
      node.append(img);
      requestAnimationFrame(() => img.classList.add('in'));
      setTimeout(() => { for (const old of [...node.children]) if (old !== img && img.isConnected) old.remove(); }, 900);
    };
    img.onerror = () => { if (!node.querySelector('img')) node.replaceChildren(el('span', { class: 'empty' }, 'Picture not found')); };
    img.src = `rc://photo/${id}/${n}?${encodeURIComponent(files[n])}`;
  };
  every(files.length > 1 ? 1000 : 3600e3, show);
  return {};
}

const QUOTES = [
  ['We suffer more often in imagination than in reality.', 'Seneca'],
  ['Brevity is the soul of wit.', 'William Shakespeare'],
  ['Fall seven times, stand up eight.', 'Japanese proverb'],
  ['A journey of a thousand miles begins with a single step.', 'Lao Tzu'],
  ['Forever is composed of nows.', 'Emily Dickinson'],
  ['What stands in the way becomes the way.', 'Marcus Aurelius'],
  ['Our life is frittered away by detail. Simplify, simplify.', 'Henry David Thoreau'],
  ['Nothing great was ever achieved without enthusiasm.', 'Ralph Waldo Emerson'],
  ['One cannot think well, love well, sleep well, if one has not dined well.', 'Virginia Woolf'],
  ['Little by little, the bird builds its nest.', 'French proverb'],
  ['Well begun is half done.', 'Greek proverb'],
  ['Smooth seas never made a skilled sailor.', 'English proverb'],
  ['The best time to plant a tree was twenty years ago. The second best time is now.', 'Proverb'],
  ['Still waters run deep.', 'English proverb'],
];

export function quote(node, { opts, every }) {
  const text = el('p', { class: 'quote-text' }), by = el('span', { class: 'note' });
  node.classList.add('quote');
  node.append(text, by);
  every(60000, (now) => {
    const day = Math.floor((now - now.getTimezoneOffset() * 60000) / 864e5);
    const [t, a] = opts.text.trim() ? [opts.text, opts.author] : QUOTES[day % QUOTES.length];
    if (text.textContent === t) return;
    text.textContent = t;
    by.textContent = a;
    by.hidden = !a;
    node.style.setProperty('--fit', (0.65 / Math.sqrt(Math.max(40, t.length))).toFixed(4));
  });
  return {};
}

// ---- Email ------------------------------------------------------------------

const sampleMail = () => [
  ['Anna Reed', 'Dinner on Friday?', 12, true], ['Northwind Travel', 'Your booking is confirmed', 95, true], ['Sam', 'Photos from the weekend', 260, false], ['City Library', 'Your book is ready to collect', 1500, false], ['Paper & Co', 'Receipt for your order', 2900, false],
].map(([from, subject, mins, unread], uid) => ({ uid, from, subject, unread, at: Date.now() - mins * 60e3 }));

export function mail(node, { opts, accounts = [], locale, preview, act }) {
  node.classList.add('mail');
  const mine = opts.account === 'all' ? accounts : accounts.filter((a) => a.id === opts.account);
  if (!mine.length && !preview) {
    node.append(el('button', { class: 'setup', type: 'button', onclick: () => act('openManager', { page: 'email' }) }, icon('mail'), accounts.length ? 'Account removed. Choose another' : 'Connect your email'));
    return {};
  }
  const count = el('span', { class: 'note' }), list = el('div', { class: 'mail-list' });
  const time = new Intl.DateTimeFormat(locale, { hour: 'numeric', minute: '2-digit' }), week = new Intl.DateTimeFormat(locale, { weekday: 'short' }), far = new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short' });
  const when = (at) => {
    if (new Date(at).toDateString() === new Date().toDateString()) return time.format(at);
    return (Date.now() - at < 6 * 864e5 ? week : far).format(at);
  };
  const name = mine.length === 1 ? mine[0].email : 'Inbox';
  node.append(el('div', { class: 'row' }, el('span', { class: 'label', title: name }, name), el('div', { class: 'alarm-head' }, count, iconButton('reset', 'Check now', () => act('refreshMail')))), list);

  function draw(items, unread) {
    count.textContent = unread === null ? '' : unread ? `${unread.toLocaleString(locale)} unread` : 'All read';
    list.replaceChildren(...items.map((m) => el('button', { type: 'button', class: `mail-row${m.unread ? ' unread' : ''}`, title: 'Open in your browser', onclick: () => act('openMail', { account: m.account, uid: m.uid }) },
      el('span', { class: 'mail-from' }, m.from), el('span', { class: 'note' }, when(m.at)), el('span', { class: 'mail-subject' }, m.subject))));
  }
  if (preview) { draw(sampleMail(), 2); return {}; }

  const message = (text, fix) => (fix
    ? el('button', { type: 'button', class: 'mail-warn', onclick: () => act('openManager', { page: 'email' }) }, text)
    : el('span', { class: 'mail-warn' }, text));
  draw([], null);
  list.append(el('span', { class: 'empty' }, 'Loading…'));
  return {
    data: {
      mail(all) {
        const got = mine.map((a) => ({ ...a, ...all[a.id] })), ready = got.filter((a) => a.loaded), failed = got.filter((a) => a.error);
        if (!ready.length && !failed.length) return;
        const items = ready.flatMap((a) => (opts.show === 'unread' ? a.unreadRecent : a.recent).map((m) => ({ ...m, account: a.id }))).sort((a, b) => b.at - a.at).slice(0, 15);
        draw(items, ready.length ? ready.reduce((n, a) => n + a.unread, 0) : null);
        if (ready.length && !items.length) list.append(el('span', { class: 'empty' }, opts.show === 'unread' ? 'Nothing unread' : 'No emails'));
        for (const a of failed.reverse()) list.prepend(a.error === 'auth' ? message(`Sign in to ${a.email} again`, true) : message(`Could not reach ${a.email}`));
      },
    },
  };
}
