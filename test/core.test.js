import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { Model } from '../src/main/model.js';
import { gpuLoad, groupProcesses } from '../src/main/sources.js';
import { Store, cleanConfig } from '../src/main/store.js';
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
