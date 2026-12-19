// When alarms ring. No Electron or DOM in here: the widget and the main process share it.

const LATE = 10 * 60e3; // Later than this (the PC was asleep or off) counts as missed.

const isTime = (t) => typeof t === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(t);
const stamp = (v) => (Number.isFinite(v) && v > 0 ? v : null);

/** The next moment after `from` that it is `time` on one of `days` (0 = Sunday; none = any day). */
export function nextRing(time, days, from) {
  const [h, m] = time.split(':').map(Number), f = new Date(from);
  for (let i = 0; i <= 8; i++) {
    const d = new Date(f.getFullYear(), f.getMonth(), f.getDate() + i, h, m);
    if (d.getTime() > from && (!days.length || days.includes(d.getDay()))) return d.getTime();
  }
  return null;
}

/**
 * {id, time: "07:30", days: [1, 2], label, on, at, snooze}. No days means once.
 * `at` is when it rings next, so one that passed while the PC was off is noticed.
 */
export function cleanAlarms(list) {
  const seen = new Set();
  return (Array.isArray(list) ? list : [])
    .filter((a) => a && typeof a.id === 'string' && isTime(a.time) && !seen.has(a.id) && seen.add(a.id))
    .map((a) => ({
      id: a.id, time: a.time, label: typeof a.label === 'string' ? a.label.slice(0, 60) : '', on: a.on === true,
      days: [...new Set(Array.isArray(a.days) ? a.days : [])].filter((d) => Number.isInteger(d) && d >= 0 && d <= 6).sort(),
      at: a.on === true ? stamp(a.at) : null, snooze: stamp(a.snooze),
    }));
}

/** Switches an alarm on or off from now. */
export const arm = (a, on, now) => ({ ...a, on, at: on ? nextRing(a.time, a.days, now) : null, snooze: null });

/** Moves alarms up to `now`. Returns the new list and which ones ring or were missed. */
export function advance(list, now) {
  const ring = [], missed = [];
  const alarms = cleanAlarms(list).map((a) => {
    const next = { ...a };
    const due = [];
    if (a.snooze && a.snooze <= now) { due.push(a.snooze); next.snooze = null; }
    if (a.on && a.at && a.at <= now) {
      due.push(a.at);
      next.on = a.days.length > 0;
      next.at = next.on ? nextRing(a.time, a.days, now) : null;
    } else if (a.on) {
      next.at = nextRing(a.time, a.days, now); // Also right after a time zone or clock change.
    }
    if (due.length) (now - Math.max(...due) > LATE ? missed : ring).push(next);
    return next;
  });
  return { alarms, ring, missed, changed: JSON.stringify(alarms) !== JSON.stringify(list ?? []) };
}

/** When something next happens in this list, or null. */
export function nextAt(alarms) {
  const times = alarms.flatMap((a) => [a.at, a.snooze]).filter(Boolean);
  return times.length ? Math.min(...times) : null;
}
