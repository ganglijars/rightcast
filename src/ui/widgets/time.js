import { arm, cleanAlarms, nextAt } from '../../shared/alarms.js';
import { big, el, icon, iconButton, ring, svg } from '../lib.js';

const SECOND = 1000, MINUTE = 60000, DAY = 86400e3;
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);

export function clock(node, { opts, locale, every }) {
  const dateFmt = new Intl.DateTimeFormat(locale, { weekday: 'long', day: 'numeric', month: 'long' });
  const date = opts.date ? el('div', { class: 'clock-date' }) : null;
  const step = opts.seconds ? SECOND : MINUTE;

  if (opts.face === 'analog') {
    node.classList.add('clock-analog');
    const hand = (cls, y) => svg('line', { class: cls, x1: 50, y1: 50, x2: 50, y2: y });
    const h = hand('hand hand-h', 27), m = hand('hand hand-m', 13), s = hand('hand hand-s', 10);
    const ticks = Array.from({ length: 12 }, (_, i) => svg('line', { class: i % 3 ? 'tick' : 'tick tick-q', x1: 50, y1: 3, x2: 50, y2: i % 3 ? 6 : 8, transform: `rotate(${i * 30} 50 50)` }));
    node.append(svg('svg', { class: 'dial', viewBox: '0 0 100 100' }, ...ticks, h, m, ...(opts.seconds ? [s] : []), svg('circle', { class: 'hub', cx: 50, cy: 50, r: 2 })), ...(date ? [date] : []));
    every(step, (now) => {
      const sec = now.getSeconds(), min = now.getMinutes() + (opts.seconds ? sec / 60 : 0);
      h.setAttribute('transform', `rotate(${(now.getHours() % 12) * 30 + min / 2} 50 50)`);
      m.setAttribute('transform', `rotate(${min * 6} 50 50)`);
      s.setAttribute('transform', `rotate(${sec * 6} 50 50)`);
      if (date) date.textContent = cap(dateFmt.format(now));
    });
    return {};
  }

  node.classList.add('clock-digital');
  const fmt = new Intl.DateTimeFormat(locale, {
    hour: 'numeric', minute: '2-digit', ...(opts.seconds && { second: '2-digit' }),
    ...(opts.hours !== 'auto' && { hourCycle: opts.hours === '24' ? 'h23' : 'h12' }),
  });
  const twelve = fmt.resolvedOptions().hour12;
  const time = el('div', { class: `clock-time${opts.seconds ? ' with-sec' : ''}${twelve ? ' with-ampm' : ''}` });
  node.append(time, ...(date ? [date] : []));
  every(step, (now) => {
    const parts = fmt.formatToParts(now);
    const main = parts.filter((p) => p.type !== 'dayPeriod').map((p) => p.value).join('').trim();
    const period = parts.find((p) => p.type === 'dayPeriod')?.value;
    time.replaceChildren(main, ...(period ? [el('small', {}, period)] : []));
    if (date) date.textContent = cap(dateFmt.format(now));
  });
  return {};
}

export function date(node, { locale, every }) {
  const f = (o) => new Intl.DateTimeFormat(locale, o);
  const weekday = f({ weekday: 'long' }), month = f({ month: 'long' });
  const top = el('div', { class: 'date-week' }), day = el('div', { class: 'date-day' }), bottom = el('div', { class: 'date-month' });
  node.classList.add('date');
  node.append(top, day, bottom);
  every(MINUTE, (now) => {
    top.textContent = cap(weekday.format(now));
    day.textContent = now.getDate();
    bottom.textContent = cap(month.format(now));
  });
  return {};
}

function firstWeekday(locale) {
  try {
    const l = new Intl.Locale(locale);
    return (l.getWeekInfo?.() ?? l.weekInfo)?.firstDay ?? 1;
  } catch { return 1; }
}

export function calendar(node, { opts, locale, every }) {
  const start = opts.start === 'auto' ? firstWeekday(locale) : Number(opts.start); // 1 = Monday ... 7 = Sunday
  const title = el('button', { class: 'cal-title', type: 'button', title: 'Back to today', onclick: () => { offset = 0; draw(); } });
  const grid = el('div', { class: 'cal-grid' });
  const monthFmt = new Intl.DateTimeFormat(locale, { month: 'long', year: 'numeric' });
  const dayFmt = new Intl.DateTimeFormat(locale, { weekday: 'narrow' });
  let offset = 0;
  const step = (n) => () => { offset += n; draw(); };
  node.classList.add('cal');
  node.append(el('div', { class: 'row' }, title, el('div', { class: 'cal-nav' }, iconButton('left', 'Previous month', step(-1)), iconButton('right', 'Next month', step(1)))), grid);

  function draw(now = new Date()) {
    const first = new Date(now.getFullYear(), now.getMonth() + offset, 1);
    const y = first.getFullYear(), m = first.getMonth();
    const lead = (first.getDay() - (start % 7) + 7) % 7;
    title.textContent = cap(monthFmt.format(first));
    // 2 January 2000 was a Sunday.
    const heads = Array.from({ length: 7 }, (_, i) => el('span', { class: 'cal-head' }, dayFmt.format(new Date(2000, 0, 2 + ((start % 7) + i) % 7))));
    const days = Array.from({ length: 42 }, (_, i) => {
      const d = new Date(y, m, 1 - lead + i);
      const today = d.toDateString() === now.toDateString();
      return el('span', { class: `cal-day${d.getMonth() === m ? '' : ' out'}${today ? ' today' : ''}` }, String(d.getDate()));
    });
    grid.replaceChildren(...heads, ...days);
  }
  let shown = '';
  every(MINUTE, (now) => { if (now.toDateString() !== shown) { shown = now.toDateString(); draw(now); } });
  return {};
}

export const cityName = (zone) => zone.split('/').at(-1).replaceAll('_', ' ');

export function world(node, { opts, locale, every }) {
  node.classList.add('list', 'world');
  const key = new Intl.DateTimeFormat('en-CA', { year: 'numeric', month: '2-digit', day: '2-digit' });
  const rows = opts.zones.flatMap((timeZone) => {
    try {
      return [{
        name: cityName(timeZone),
        time: new Intl.DateTimeFormat(locale, { hour: 'numeric', minute: '2-digit', timeZone }),
        day: new Intl.DateTimeFormat('en-CA', { year: 'numeric', month: '2-digit', day: '2-digit', timeZone }),
        out: el('span', { class: 'world-time' }), note: el('span', { class: 'note' }),
      }];
    } catch { return []; } // Not a time zone this system knows.
  });
  node.append(...(rows.length ? rows.map((r) => el('div', { class: 'world-row' }, el('div', { class: 'world-place' }, el('span', { class: 'world-name' }, r.name), r.note), r.out)) : [el('span', { class: 'empty' }, 'Add a city in Edit layout')]));
  every(MINUTE, (now) => {
    const here = Date.parse(key.format(now));
    for (const r of rows) {
      r.out.textContent = r.time.format(now);
      const diff = Math.round((Date.parse(r.day.format(now)) - here) / DAY);
      r.note.textContent = diff > 0 ? 'Tomorrow' : diff < 0 ? 'Yesterday' : 'Today';
    }
  });
  return {};
}

export function countdown(node, { opts, every }) {
  const given = opts.date ? new Date(opts.date) : null;
  const custom = given && !Number.isNaN(given.getTime());
  const title = el('span', { class: 'label' }, opts.title || (custom ? 'Countdown' : 'New Year'));
  const value = el('div', { class: 'value xl' }), note = el('span', { class: 'note' });
  node.classList.add('countdown');
  node.append(title, value, note);
  every(MINUTE, (now) => {
    const target = custom ? given : new Date(now.getFullYear() + 1, 0, 1);
    // Round up to the minute, so the display reaches zero when the moment does.
    const mins = Math.ceil((target - now) / MINUTE);
    if (mins <= 0) {
      value.replaceChildren(...big('Now'));
      note.textContent = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' }).format(target);
      return;
    }
    const d = Math.floor(mins / 1440), h = Math.floor((mins % 1440) / 60), m = mins % 60;
    if (d) {
      value.replaceChildren(...big(String(d), d === 1 ? 'day' : 'days'));
      note.textContent = `${h} h ${m} min`;
    } else {
      value.replaceChildren(...(h ? [...big(String(h), 'h'), ' ', ...big(String(m), 'min')] : big(String(m), 'min')));
      note.textContent = 'to go';
    }
  });
  return {};
}

const PRESETS = [5, 15, 25, 50];

export function timer(node, { state, save, every }) {
  let s = { dur: 25 * MINUTE, left: null, endsAt: null, ...state };
  const r = ring(), time = el('div', { class: 'timer-time' });
  const toggle = el('button', { class: 'icon-btn round accent', type: 'button', onclick: () => {
    const left = remaining();
    if (s.endsAt && left > 0) set({ left, endsAt: null });
    else set({ left: null, endsAt: Date.now() + (s.endsAt ? s.dur : left) });
  } });
  const reset = iconButton('reset', 'Reset', () => set({ left: null, endsAt: null }), 'round');
  const picks = el('div', { class: 'timer-picks' }, PRESETS.map((m) => el('button', { class: 'pill', type: 'button', onclick: () => set({ dur: m * MINUTE, left: null, endsAt: null }) }, String(m))));
  node.classList.add('timer');
  node.append(el('div', { class: 'ring-wrap' }, r.node, el('div', { class: 'ring-mid' }, time)), el('div', { class: 'timer-side' }, el('div', { class: 'timer-main' }, toggle, reset), picks));

  function remaining() { return s.endsAt ? Math.max(0, s.endsAt - Date.now()) : s.left ?? s.dur; }
  function set(patch) { s = { ...s, ...patch }; save(s); draw(); }
  function draw() {
    const left = remaining(), running = Boolean(s.endsAt) && left > 0, done = Boolean(s.endsAt) && left === 0;
    const sec = Math.ceil(left / 1000);
    time.textContent = done ? 'Done' : `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;
    r.set((100 * left) / s.dur);
    const name = running ? 'Pause' : done ? 'Start again' : 'Start';
    if (toggle.title !== name) {
      toggle.title = name;
      toggle.setAttribute('aria-label', name);
      toggle.replaceChildren(icon(running ? 'pause' : 'play'));
    }
    node.classList.toggle('done', done);
    [...picks.children].forEach((b, i) => b.classList.toggle('on', PRESETS[i] * MINUTE === s.dur));
  }
  every(SECOND, draw);
  return { state(next) { s = { ...s, ...next }; draw(); } };
}

// ---- Alarm ------------------------------------------------------------------

export const clockFormat = (locale, hours) => new Intl.DateTimeFormat(locale, {
  hour: 'numeric', minute: '2-digit', ...(hours !== 'auto' && { hourCycle: hours === '24' ? 'h23' : 'h12' }),
});
/** "07:30" the way this user writes it. */
export const clockTime = (fmt, time) => fmt.format(new Date(2000, 0, 2, ...time.split(':').map(Number)));

const until = (ms) => {
  const mins = Math.max(1, Math.ceil(ms / MINUTE)), d = Math.floor(mins / 1440), h = Math.floor((mins % 1440) / 60), m = mins % 60;
  return `in ${d ? `${d} d ${h} h` : h ? `${h} h ${m} min` : `${m} min`}`;
};

export function alarm(node, { opts, state, locale, preview, save, every }) {
  let alarms = cleanAlarms(state.alarms), editing = false;
  if (preview) alarms = [['07:30', [1, 2, 3, 4, 5], 'Wake up', true], ['09:00', [0, 6], 'Weekend', true], ['18:15', [], 'Gym', false]].map(([time, days, label, on], i) => arm({ id: String(i), time, days, label }, on, Date.now()));
  const fmt = clockFormat(locale, opts.hours), weekday = (style, d) => new Intl.DateTimeFormat(locale, { weekday: style }).format(new Date(2000, 0, 2 + d));
  const first = firstWeekday(locale) % 7, week = Array.from({ length: 7 }, (_, i) => (first + i) % 7);
  const next = el('span', { class: 'note' }), list = el('div', { class: 'alarm-list' });
  const add = iconButton('plus', 'Add alarm', () => edit(null));
  node.classList.add('alarm');

  const days = (a) => {
    if (!a.days.length) return a.on && a.at ? (new Date(a.at).toDateString() === new Date().toDateString() ? 'Today' : 'Tomorrow') : 'Once';
    if (a.days.length === 7) return 'Every day';
    const key = a.days.join();
    if (key === '1,2,3,4,5') return 'Weekdays';
    if (key === '0,6') return 'Weekends';
    return week.filter((d) => a.days.includes(d)).map((d) => weekday('short', d)).join(' ');
  };
  function set(list2) { alarms = cleanAlarms(list2).sort((a, b) => a.time.localeCompare(b.time)); save({ alarms }); draw(); }

  function draw() {
    if (editing) return;
    const at = nextAt(alarms);
    next.textContent = at ? until(at - Date.now()) : '';
    list.replaceChildren(...(alarms.length ? alarms.map((a) => {
      const on = a.on || Boolean(a.snooze), time = clockTime(fmt, a.time);
      const note = [a.label, a.snooze ? `Snoozed until ${fmt.format(a.snooze)}` : days(a)].filter(Boolean).join(', ');
      return el('div', { class: `alarm-row${on ? '' : ' off'}` },
        el('button', { type: 'button', class: 'alarm-open', title: 'Change', 'aria-label': `Change ${time}`, onclick: () => edit(a) },
          el('span', { class: 'alarm-time' }, time), el('span', { class: 'note' }, note)),
        el('button', { type: 'button', class: 'switch', role: 'switch', 'aria-checked': String(on), 'aria-label': `Alarm ${time}`, onclick: () => set(alarms.map((v) => (v.id === a.id ? arm(v, !on, Date.now()) : v))) }));
    }) : [el('button', { type: 'button', class: 'setup', onclick: () => edit(null) }, icon('plus'), 'Add an alarm')]));
    node.replaceChildren(el('div', { class: 'row' }, el('span', { class: 'label' }, 'Alarm'), el('div', { class: 'alarm-head' }, next, add)), list);
  }

  function edit(a) {
    editing = true;
    const picked = new Set(a?.days);
    const time = el('input', { type: 'time', class: 'alarm-input', required: true, 'aria-label': 'Time' });
    time.value = a?.time ?? '07:00';
    const label = el('input', { type: 'text', class: 'alarm-name', placeholder: 'Name', 'aria-label': 'Name', maxlength: '60' });
    label.value = a?.label ?? '';
    const close = () => { editing = false; draw(); };
    const done = () => {
      if (!time.value) return; // Not a full time yet.
      editing = false;
      const rest = alarms.filter((v) => v.id !== a?.id);
      set([...rest, arm({ id: a?.id ?? crypto.randomUUID(), time: time.value.slice(0, 5), days: [...picked].sort(), label: label.value.trim() }, true, Date.now())]);
    };
    node.replaceChildren(el('form', { class: 'alarm-form', onsubmit: (e) => { e.preventDefault(); done(); } },
      el('div', { class: 'row' }, time, iconButton('x', 'Cancel', close)),
      el('div', { class: 'alarm-days', role: 'group', 'aria-label': 'Repeat on' }, week.map((d) => {
        const b = el('button', { type: 'button', title: weekday('long', d), 'aria-label': weekday('long', d), 'aria-pressed': String(picked.has(d)), onclick: () => {
          if (!picked.delete(d)) picked.add(d);
          b.setAttribute('aria-pressed', String(picked.has(d)));
        } }, weekday('narrow', d));
        return b;
      })),
      label,
      el('div', { class: 'row' },
        a ? el('button', { type: 'button', class: 'pill', onclick: () => { editing = false; set(alarms.filter((v) => v.id !== a.id)); } }, 'Delete') : el('span', { class: 'note' }, 'No days: rings once'),
        el('button', { type: 'submit', class: 'pill save' }, 'Save'))));
  }

  every(MINUTE, draw);
  return { state(v) { alarms = cleanAlarms(v.alarms); draw(); } };
}
