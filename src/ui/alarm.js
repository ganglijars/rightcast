// The window that appears when an alarm rings. It also makes the sound.
import { applyTheme, el, icon } from './lib.js';
import { clockFormat, clockTime } from './widgets/time.js';

const act = (name, payload) => window.rc.act(name, payload);
const root = document.querySelector('.ringer');
// Notes as [frequency, start], then how long one round lasts. All in Hz and seconds.
const TUNES = {
  chime: { notes: [[659.3, 0], [830.6, 0.28], [987.8, 0.56], [830.6, 0.84]], every: 2.6, length: 1.5, type: 'sine', peak: 0.45 },
  beep: { notes: [[1046.5, 0], [1046.5, 0.22], [1046.5, 0.44]], every: 1.3, length: 0.14, type: 'triangle', peak: 0.5 },
};
let sound = null;

function play(name) {
  if (sound?.name === name) return;
  sound?.stop();
  sound = null;
  const tune = TUNES[name];
  if (!tune) return;
  const ctx = new AudioContext(), master = ctx.createGain();
  master.connect(ctx.destination);
  // Starts soft and gets to full volume after 15 seconds.
  master.gain.setValueAtTime(0.25, ctx.currentTime);
  master.gain.linearRampToValueAtTime(1, ctx.currentTime + 15);
  const round = () => {
    for (const [freq, start] of tune.notes) {
      const osc = ctx.createOscillator(), gain = ctx.createGain(), t = ctx.currentTime + 0.05 + start;
      osc.type = tune.type;
      osc.frequency.value = freq;
      gain.gain.setValueAtTime(0, t);
      gain.gain.linearRampToValueAtTime(tune.peak, t + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.001, t + tune.length);
      osc.connect(gain).connect(master);
      osc.start(t);
      osc.stop(t + tune.length + 0.05);
    }
  };
  round();
  const timer = setInterval(round, tune.every * 1000);
  sound = { name, ctx, stop() { clearInterval(timer); ctx.close(); } };
}

function show(v) {
  if (!v.items.length) return;
  applyTheme(root, v.settings, v.dark);
  const last = v.items.at(-1), names = v.items.map((a) => a.label).filter(Boolean);
  root.replaceChildren(
    el('div', { class: 'ringer-head' }, icon('bell'), el('span', {}, names.join(', ') || 'Alarm')),
    el('div', { class: 'ringer-time' }, clockTime(clockFormat(v.locale, v.hours), last.time)),
    el('div', { class: 'ringer-foot' },
      el('button', { type: 'button', class: 'btn', onclick: () => act('snoozeAlarm') }, `Snooze ${v.snooze} min`),
      el('button', { type: 'button', class: 'btn primary', onclick: () => act('stopAlarm') }, 'Stop')));
  play(v.sound);
}

window.rc.on('ring', show);
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') act('stopAlarm'); });
show(await act('ringing'));
