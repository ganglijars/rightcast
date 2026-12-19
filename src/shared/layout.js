// Pure geometry: snapping, keeping widgets on screen, finding free space.
// All rectangles are local to a display's work area.

export const GRID = 16;

export const snap = (n) => Math.round(n / GRID) * GRID;

export function clampRect(r, area) {
  const w = Math.min(r.w, area.width);
  const h = Math.min(r.h, area.height);
  return {
    x: Math.max(0, Math.min(r.x, area.width - w)),
    y: Math.max(0, Math.min(r.y, area.height - h)),
    w, h,
  };
}

export function overlaps(a, b, gap = 0) {
  return a.x < b.x + b.w + gap && b.x < a.x + a.w + gap && a.y < b.y + b.h + gap && b.y < a.y + a.h + gap;
}

/** First free spot, filling columns from the top right. Falls back to a cascade when full. */
export function findSpot(taken, w, h, area, margin = GRID * 2) {
  const right = Math.floor((area.width - margin - w) / GRID) * GRID;
  for (let x = right; x >= margin; x -= GRID) {
    for (let y = margin; y + h <= area.height - margin; y += GRID) {
      const r = { x, y, w, h };
      const hit = taken.find((t) => overlaps(r, t, GRID));
      if (!hit) return r;
      // Jump past the widget in the way instead of testing every row behind it.
      y = Math.max(y, Math.ceil((hit.y + hit.h) / GRID) * GRID);
    }
  }
  const step = (taken.length % 10) * GRID * 2;
  return clampRect({ x: margin + step, y: margin + step, w, h }, area);
}

/** Which connected display a saved widget belongs on: same id, else same shape and place, else the main one. */
export function resolveDisplay(ref, displays) {
  return displays.find((d) => d.id === ref?.id)
    ?? displays.find((d) => ref && d.x === ref.x && d.y === ref.y && d.width === ref.width && d.height === ref.height)
    ?? displays.find((d) => d.primary)
    ?? displays[0];
}
