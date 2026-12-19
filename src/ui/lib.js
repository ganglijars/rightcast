// Small helpers shared by every page and widget.

export function el(tag, attrs = {}, ...kids) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith('on')) node.addEventListener(k.slice(2), v);
    else if (k === 'style') for (const [p, x] of Object.entries(v)) node.style.setProperty(p, x);
    else if (k in node && k !== 'list' && typeof v !== 'string') node[k] = v;
    else node.setAttribute(k, v === true ? '' : v);
  }
  node.append(...kids.flat().filter((c) => c !== null && c !== undefined && c !== false));
  return node;
}

const NS = 'http://www.w3.org/2000/svg';
export function svg(tag, attrs = {}, ...kids) {
  const node = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
  node.append(...kids);
  return node;
}

const ICONS = {
  plus: 'M12 5v14M5 12h14',
  x: 'M6 6l12 12M18 6L6 18',
  check: 'M5 12.5l4.5 4.5L19 7.5',
  play: 'M8 5.5v13l10.5-6.5z',
  pause: 'M8.5 6v12M15.5 6v12',
  next: 'M6 6v12l8.5-6zM18 6v12',
  prev: 'M18 6v12l-8.5-6zM6 6v12',
  left: 'M14.5 6l-6 6 6 6',
  right: 'M9.5 6l6 6-6 6',
  down: 'M12 5v14M6.5 13.5L12 19l5.5-5.5',
  up: 'M12 19V5M6.5 10.5L12 5l5.5 5.5',
  trash: 'M5 7h14M10 7V4.5h4V7M7 7l.8 12.5h8.4L17 7',
  reset: 'M5 12a7 7 0 107-7c-2.500 0-4.500 1.200-5.800 3M5.500 4v4.500H10',
  copy: 'M9 9h10v10H9zM5 15V5h10',
  screen: 'M4 5h16v11H4zM9 20h6',
  grid: 'M4 4h6.500v6.500H4zM13.500 4H20v6.500h-6.500zM4 13.500h6.500V20H4zM13.500 13.500H20V20h-6.500z',
  layers: 'M12 4l8 4.500-8 4.500-8-4.500zM4 13l8 4.500 8-4.500',
  sliders: 'M4 8h9M17 8h3M4 16h3M11 16h9M15 5.700v4.600M9 13.700v4.600',
  move: 'M12 4v16M4 12h16M9.500 6.500L12 4l2.500 2.500M9.500 17.500L12 20l2.500-2.500M6.500 9.500L4 12l2.500 2.500M17.500 9.500L20 12l-2.500 2.500',
  bolt: 'M13 3L6 13.500h5L10 21l8-11h-5.500z',
  note: 'M9 18V6l10-2v12M9 18a2.500 2.500 0 11-5 0 2.500 2.500 0 015 0zM19 16a2.500 2.500 0 11-5 0 2.500 2.500 0 015 0z',
  bell: 'M6 16.500V11a6 6 0 0112 0v5.500l1.500 2h-15zM10 21h4',
  mail: 'M4 5.500h16v13H4zM4.500 6.500L12 13l7.500-6.500',
  search: 'M10.500 17a6.500 6.500 0 100-13 6.500 6.500 0 000 13zM15.500 15.500L20 20',
  image: 'M4 5h16v14H4zM4 16l5-5 4 4 2.500-2.500L20 17M15.500 9.500h.01',
};

export function icon(name, cls = '') {
  return svg('svg', { viewBox: '0 0 24 24', class: `icon ${cls}`, 'aria-hidden': 'true' }, svg('path', { d: ICONS[name] }));
}

export const iconButton = (name, label, onclick, cls = '') => el('button', { type: 'button', class: `icon-btn ${cls}`, title: label, 'aria-label': label, onclick }, icon(name));

const UNITS = ['B', 'KB', 'MB', 'GB', 'TB', 'PB'];
/** [number, unit], so the two can be styled apart. */
export function bytes(n, digits = 1) {
  let i = 0;
  while (n >= 999.5 && i < UNITS.length - 1) { n /= 1024; i++; }
  const d = i === 0 || n >= 100 ? 0 : Math.min(digits, n >= 10 ? 1 : 2);
  return [n.toFixed(d), UNITS[i]];
}

export function rate(bytesPerSec, unit) {
  if (unit === 'bits') {
    const mbit = (bytesPerSec * 8) / 1e6;
    return mbit < 1 ? [Math.round(mbit * 1000).toString(), 'Kbit/s'] : [mbit.toFixed(mbit >= 100 ? 0 : 1), 'Mbit/s'];
  }
  if (bytesPerSec < 1024) return ['0', 'KB/s'];
  const [n, u] = bytes(bytesPerSec);
  return [u === 'KB' ? Math.round(Number(n)).toString() : n, `${u}/s`];
}

/** A filled line chart that stretches to its container. */
export function spark(max, points = 60) {
  const area = svg('path', { class: 'spark-area' }), line = svg('path', { class: 'spark-line' });
  const node = svg('svg', { class: 'spark', viewBox: `0 0 ${points - 1} 100`, preserveAspectRatio: 'none', 'aria-hidden': 'true' }, area, line);
  return {
    node,
    set(values) {
      const top = max ?? Math.max(...values, 50 * 1024) * 1.1;
      const pts = values.map((v, i) => `${points - values.length + i} ${(98 - (94 * Math.min(v, top)) / top).toFixed(1)}`);
      if (pts.length < 2) return;
      line.setAttribute('d', `M${pts.join('L')}`);
      area.setAttribute('d', `M${points - values.length} 100L${pts.join('L')}L${points - 1} 100Z`);
    },
  };
}

export function ring() {
  const C = 2 * Math.PI * 44;
  const arc = svg('circle', { class: 'ring-arc', cx: 50, cy: 50, r: 44, 'stroke-dasharray': `0 ${C}` });
  const node = svg('svg', { class: 'ring', viewBox: '0 0 100 100', 'aria-hidden': 'true' }, svg('circle', { class: 'ring-track', cx: 50, cy: 50, r: 44 }), arc);
  return { node, set(pct) { arc.setAttribute('stroke-dasharray', `${(C * Math.min(100, pct)) / 100} ${C}`); arc.style.opacity = pct < 0.5 ? 0 : 1; } };
}

export function bar() {
  const fill = el('i');
  return { node: el('div', { class: 'bar' }, fill), set(pct) { fill.style.width = `${Math.max(0, Math.min(100, pct))}%`; } };
}

export const big = (value, unit) => [el('b', {}, value), unit ? el('small', {}, unit) : null].filter(Boolean);

/** Colors, corner radius and card style for a page or a single widget. */
export function applyTheme(node, s, dark) {
  node.dataset.theme = dark ? 'dark' : 'light';
  node.style.setProperty('--accent', s.accent);
  node.style.setProperty('--alpha', `${Math.round(s.opacity * 100)}%`);
  node.style.setProperty('--radius', `${s.radius}px`);
}
