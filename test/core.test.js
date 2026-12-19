import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { Mail, problem, PROVIDERS } from '../src/main/mail.js';
import { Model } from '../src/main/model.js';
import { gpuLoad, groupProcesses } from '../src/main/sources.js';
import { Store, cleanConfig } from '../src/main/store.js';
import { advance, arm, cleanAlarms, nextAt, nextRing } from '../src/shared/alarms.js';
import { CATALOG, defaultOpts } from '../src/shared/catalog.js';
import { GRID, clampRect, findSpot, overlaps, resolveDisplay } from '../src/shared/layout.js';

const MAIN = { id: '1', x: 0, y: 0, width: 2560, height: 1392, primary: true };
const SIDE = { id: '2', x: -1080, y: 0, width: 1080, height: 1919, primary: false };
const make = (displays = [MAIN, SIDE], raw = {}) => new Model(cleanConfig(raw), () => displays);

test('catalog sizes fit the grid and respect their minimum', () => {
  for (const [type, c] of Object.entries(CATALOG)) {
    for (const n of [c.w, c.h, ...c.min]) assert.equal(n % GRID, 0, `${type}: ${n}`);
    assert.ok(c.w >= c.min[0] && c.h >= c.min[1], type);
  }
});

test('new widgets never land on top of others until the screen is full', () => {
  const m = make();
  for (const type of Object.keys(CATALOG)) m.add(type, '1');
  const w = m.placed();
  assert.equal(w.length, Object.keys(CATALOG).length);
  for (let i = 0; i < w.length; i++) for (let j = i + 1; j < w.length; j++) assert.ok(!overlaps(w[i], w[j]), `${w[i].type} / ${w[j].type}`);
});

test('a full screen still gives a visible position', () => {
  const area = { width: 400, height: 300 };
  const r = findSpot([{ x: 0, y: 0, w: 400, h: 300 }], 320, 200, area);
  assert.deepEqual(clampRect(r, area), r);
});

test('the starter layout is on screen and does not overlap, also on a small laptop', () => {
  for (const displays of [[MAIN, SIDE], [{ ...MAIN, width: 1366, height: 720 }]]) {
    const m = make(displays);
    m.starter();
    const w = m.placed();
    assert.ok(w.length >= 4);
    for (const a of w) {
      const raw = m.find(a.id);
      assert.deepEqual([a.x, a.y], [raw.x, raw.y]);
      for (const b of w) if (a !== b && a.displayId === b.displayId) assert.ok(!overlaps(a, b));
    }
  }
});

test('unplugging a screen shows its widgets on the main one and restores them after', () => {
  let displays = [MAIN, SIDE];
  const m = new Model(cleanConfig({}), () => displays);
  const { id } = m.add('clock', '2');
  const before = m.placed()[0];
  displays = [MAIN];
  assert.equal(m.placed()[0].displayId, '1');
  displays = [MAIN, { ...SIDE, id: '99' }]; // Windows may hand out a new id.
  assert.equal(m.placed()[0].displayId, '99');
  assert.deepEqual([m.placed()[0].x, m.placed()[0].y], [before.x, before.y]);
  assert.ok(m.find(id));
  assert.equal(resolveDisplay(null, displays).id, '1');
});

test('placing snaps, keeps the minimum size and stays on screen', () => {
  const m = make();
  const { id } = m.add('cpu', '1');
  m.place({ id, x: 5000, y: -50, w: 10, h: 10, displayId: '1' });
  const w = m.find(id);
  assert.deepEqual([w.w, w.h], CATALOG.cpu.min);
  assert.equal(w.x + w.w, MAIN.width);
  assert.equal(w.y, 0);
  assert.equal(m.place({ id, x: NaN, y: 0, w: 100, h: 100, displayId: '1' }), false);
  assert.ok(m.moveToNextDisplay(id));
  assert.equal(m.placed()[0].displayId, '2');
});

test('undo brings back a removed note with its text', () => {
  const m = make();
  const { id } = m.add('notes');
  m.saveState(id, { text: 'keep me' });
  m.remove(id);
  assert.equal(m.data.states[id], undefined);
  assert.ok(m.undo());
  assert.equal(m.data.states[id].text, 'keep me');
  assert.ok(m.find(id));
});

test('undo does not roll back text written since', () => {
  const m = make();
  const { id } = m.add('notes');
  m.saveState(id, { text: 'old' });
  m.update({ id, style: 'solid' });
  m.saveState(id, { text: 'new' });
  m.undo();
  assert.equal(m.find(id).style, null);
  assert.equal(m.data.states[id].text, 'new');
});

test('switching layouts keeps notes and the layout you left', () => {
  const m = make();
  const note = m.add('notes');
  m.saveState(note.id, { text: 'v1' });
  m.savePreset('Work');
  m.saveState(note.id, { text: 'v2' });
  m.remove(note.id);
  const extra = m.add('notes');
  m.saveState(extra.id, { text: 'only here' });
  assert.ok(m.applyPreset('Work'));
  assert.equal(m.data.states[note.id].text, 'v2');
  assert.ok(m.applyPreset('Previous layout'));
  assert.ok(m.find(extra.id));
  assert.equal(m.data.states[extra.id].text, 'only here');
});

test('updates reject bad values', () => {
  const m = make();
  const { id } = m.add('clock');
  m.update({ id, opts: { face: 'nonsense', seconds: true }, accent: 'red' });
  const w = m.find(id);
  assert.equal(w.opts.face, 'digital');
  assert.equal(w.opts.seconds, true);
  assert.equal(w.accent, null);
  assert.equal(m.add('constructor'), null);
});

test('config survives junk', () => {
  for (const raw of [null, 5, [], { widgets: 'x', settings: 3, states: [], presets: {} }, { widgets: [null, {}, { id: 'a', type: 'nope' }, { id: 'b', type: 'cpu', w: 'x' }, { id: 'b', type: 'cpu' }] }]) {
    const c = cleanConfig(raw);
    assert.ok(c.widgets.every((w) => CATALOG[w.type]));
    assert.ok(c.widgets.length <= 1);
  }
  assert.deepEqual(cleanConfig({ widgets: [{ id: 'b', type: 'weather' }] }).widgets[0].opts, defaultOpts('weather'));
});

test('a damaged config file falls back to the backup', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rightcast-'));
  try {
    const a = new Store(dir);
    assert.ok(a.isNew);
    a.data.settings.radius = 4;
    a.flush();
    fs.writeFileSync(path.join(dir, 'config.json'), '{"settings": ');
    const b = new Store(dir);
    assert.equal(b.isNew, false);
    assert.equal(b.data.settings.radius, 4);
    assert.ok(fs.existsSync(path.join(dir, 'config.json.broken')));
  } finally {
    fs.rmSync(dir, { recursive: true });
  }
});

test('GPU load is the busiest engine summed over processes', () => {
  assert.equal(gpuLoad([
    { name: 'pid_1_luid_a_phys_0_eng_0_engtype_3D', value: 30 },
    { name: 'pid_2_luid_a_phys_0_eng_0_engtype_3D', value: 25 },
    { name: 'pid_2_luid_a_phys_0_eng_1_engtype_Copy', value: 40 },
  ]), 55);
  assert.equal(gpuLoad([]), 0);
});

test('processes with the same name are one row', () => {
  const r = groupProcesses(
    [{ name: 'chrome', value: 80 }, { name: 'chrome#1', value: 80 }, { name: 'Idle', value: 900 }, { name: '_Total', value: 1600 }],
    [{ name: 'chrome', value: 100 }, { name: 'code', value: 500 }], 16);
  assert.deepEqual(r.cpu[0], { name: 'chrome', cpu: 10, mem: 100 });
  assert.equal(r.mem[0].name, 'code');
});

const at = (...v) => new Date(...v).getTime();
const SAT = at(2026, 11, 19, 8, 0); // A Saturday.

test('an alarm rings at the next matching time and day', () => {
  assert.equal(nextRing('09:30', [], SAT), at(2026, 11, 19, 9, 30));
  assert.equal(nextRing('08:00', [], SAT), at(2026, 11, 20, 8, 0), 'this very minute means tomorrow');
  assert.equal(nextRing('07:00', [1, 2, 3, 4, 5], SAT), at(2026, 11, 21, 7, 0));
  assert.equal(nextRing('07:00', [6], SAT), at(2026, 11, 26, 7, 0), 'same weekday, already past: next week');
  assert.equal(nextRing('00:00', [], at(2026, 11, 31, 23, 59)), at(2027, 0, 1));
  // Over the spring and autumn clock changes it stays at the same time of day.
  for (const d of [[2027, 2, 27, 12], [2027, 2, 13, 12], [2027, 9, 30, 12], [2027, 10, 6, 12]]) assert.equal(new Date(nextRing('07:00', [], at(...d))).getHours(), 7);
});

test('a one-time alarm rings once, a repeating one moves to its next day', () => {
  const once = arm({ id: 'a', time: '09:00', days: [], label: '' }, true, SAT), daily = arm({ id: 'b', time: '09:00', days: [6, 1], label: 'x' }, true, SAT);
  assert.equal(advance([once, daily], SAT + 1000).ring.length, 0);
  const r = advance([once, daily], at(2026, 11, 19, 9, 0));
  assert.deepEqual(r.ring.map((a) => a.id), ['a', 'b']);
  assert.deepEqual([r.alarms[0].on, r.alarms[0].at], [false, null]);
  assert.deepEqual([r.alarms[1].on, r.alarms[1].at], [true, at(2026, 11, 21, 9, 0)]);
  const again = advance(r.alarms, at(2026, 11, 19, 9, 0, 1));
  assert.equal(again.ring.length, 0);
  assert.equal(again.changed, false);
  assert.equal(nextAt(r.alarms), at(2026, 11, 21, 9, 0));
});

test('an alarm slept through is reported as missed, a slightly late one still rings', () => {
  const a = arm({ id: 'a', time: '09:00', days: [], label: '' }, true, SAT);
  assert.equal(advance([a], at(2026, 11, 19, 9, 5)).ring.length, 1);
  const late = advance([a], at(2026, 11, 19, 14, 0));
  assert.deepEqual([late.ring.length, late.missed.length, late.alarms[0].on], [0, 1, false]);
});

test('snooze rings again once, and switching off clears it', () => {
  const a = { ...arm({ id: 'a', time: '09:00', days: [], label: '' }, false, SAT), snooze: SAT + 300e3 };
  assert.equal(nextAt([a]), SAT + 300e3);
  const r = advance([a], SAT + 300e3);
  assert.equal(r.ring.length, 1);
  assert.equal(r.alarms[0].snooze, null);
  assert.equal(arm(a, false, SAT).snooze, null);
});

test('alarms follow a clock change and survive junk', () => {
  const a = { ...arm({ id: 'a', time: '09:00', days: [], label: '' }, true, SAT), at: at(2026, 11, 19, 15, 0) };
  assert.equal(advance([a], SAT).alarms[0].at, at(2026, 11, 19, 9, 0));
  assert.deepEqual(cleanAlarms([null, {}, { id: 'a', time: '25:00' }, { id: 'b', time: '9:00' }, 'x']), []);
  assert.deepEqual(cleanAlarms([{ id: 'a', time: '09:00', days: [1, 1, 9, 'x'], on: 1 }])[0].days, [1]);
  assert.deepEqual(advance(undefined, SAT).alarms, []);
});

const crypt = { encrypt: (t) => Buffer.from(t).toString('base64'), decrypt: (t) => Buffer.from(t, 'base64').toString() };
const refused = () => Object.assign(new Error('no'), { authenticationFailed: true });
const INBOX = { unread: 1, recent: [{ uid: 7, messageId: '<a+b@x.y>', at: 1, unread: true }], unreadRecent: [] };
const inTemp = async (fn) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rightcast-'));
  try { await fn(dir); } finally { fs.rmSync(dir, { recursive: true }); }
};

test('an email account is saved only when it works, and never shown with its password', () => inTemp(async (dir) => {
  const tried = [];
  const mail = new Mail(dir, crypt, async (p, user, pass) => { tried.push([p.host, user, pass]); if (pass !== 'goodpass') throw refused(); return INBOX; });
  assert.deepEqual(await mail.add({ provider: 'google', email: 'me', password: 'x' }), { error: 'email' });
  assert.deepEqual(await mail.add({ provider: 'constructor', email: 'me@x.com', password: 'x' }), { error: 'email' });
  assert.deepEqual(await mail.add({ provider: 'google', email: 'me@x.com', password: ' ' }), { error: 'password' });
  assert.deepEqual(await mail.add({ provider: 'google', email: 'me@x.com', password: 'bad' }), { error: 'auth' });
  assert.equal(mail.list().length, 0);
  assert.deepEqual(await mail.add({ provider: 'google', email: 'me@x.com', password: 'good pass' }), { ok: true });
  assert.deepEqual(tried.at(-1), ['imap.gmail.com', 'me@x.com', 'goodpass']);
  await mail.add({ provider: 'google', email: 'ME@x.com', password: 'goodpass' });
  assert.equal(mail.list().length, 1, 'signing in again replaces the account');
  assert.deepEqual(Object.keys(mail.list()[0]), ['id', 'provider', 'email']);
  assert.ok(!fs.readFileSync(path.join(dir, 'accounts.json'), 'utf8').includes('goodpass'));
  const { id } = new Mail(dir, crypt).list()[0];
  assert.equal(mail.link(id, 7), 'https://mail.google.com/mail/?authuser=ME%40x.com#search/rfc822msgid%3Aa%2Bb%40x.y');
  mail.remove(id);
  assert.equal(new Mail(dir, crypt).list().length, 0);
}));

test('iCloud is tried with the short name first, then the full address', () => {
  assert.deepEqual(PROVIDERS.icloud.users('a.b@icloud.com'), ['a.b', 'a.b@icloud.com']);
  assert.deepEqual(PROVIDERS.icloud.users('a@mydomain.com'), ['a@mydomain.com']);
});

test('losing the connection keeps the emails, and a refused password is not retried', () => inTemp(async (dir) => {
  let answer = () => INBOX, calls = 0;
  const mail = new Mail(dir, crypt, async () => { calls++; return answer(); });
  await mail.add({ provider: 'icloud', email: 'me@icloud.com', password: 'p' });
  const { id } = mail.list()[0], source = mail.source();
  assert.deepEqual(await source.read(), { [id]: { error: null, ...INBOX, loaded: true } });
  assert.equal(await source.read(), undefined, 'nothing new');
  assert.equal(calls, 1);
  const real = Date.now;
  try {
    let shift = 121e3;
    Date.now = () => real() + shift;
    answer = () => { throw new Error('offline'); };
    const off = (await source.read())[id];
    assert.deepEqual([off.error, off.recent.length], ['network', 1]);
    shift += 61e3;
    answer = () => { throw refused(); };
    assert.equal((await source.read())[id].error, 'auth');
    shift += 600e3;
    await source.read();
    assert.equal(calls, 3);
    mail.expire();
    await source.read();
    assert.equal(calls, 4, 'Check now tries again');
  } finally { Date.now = real; }
  assert.equal(problem(Object.assign(refused(), { serverResponseCode: 'UNAVAILABLE' })), 'network');
}));
