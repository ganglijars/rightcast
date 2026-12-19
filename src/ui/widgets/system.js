import { bar, big, bytes, el, icon, rate, ring, spark } from '../lib.js';

/** CPU, memory, GPU and battery share one design: a label, a number and a graph, ring or bar. */
function meter(node, { label, view }) {
  const name = el('span', { class: 'label' }, label), value = el('div', { class: 'value' }, '–'), note = el('span', { class: 'note' });
  const chart = view === 'ring' ? ring() : view === 'bar' ? bar() : spark(100);
  node.classList.add('meter', `meter-${view}`);
  if (view === 'ring') node.append(el('div', { class: 'ring-wrap' }, chart.node, el('div', { class: 'ring-mid' }, value, name)));
  else node.append(el('div', { class: 'row' }, name, note), value, chart.node);
  return {
    set(pct, history, text = '') {
      value.replaceChildren(...big(String(Math.round(pct)), '%'));
      note.textContent = text;
      chart.node.style.display = '';
      chart.set(view === 'graph' ? history : pct);
    },
    none(text) { chart.node.style.display = 'none'; value.replaceChildren(el('span', { class: 'empty' }, text)); },
  };
}

export function cpu(node, { opts }) {
  const m = meter(node, { label: 'CPU', view: opts.view });
  return { data: { cpu: (d) => m.set(d.pct, d.history) } };
}

export function ram(node, { opts }) {
  const m = meter(node, { label: 'Memory', view: opts.view });
  return { data: { ram: (d) => m.set(d.pct, d.history, `${bytes(d.used).join(' ')}`) } };
}

export function gpu(node, { opts }) {
  const m = meter(node, { label: 'GPU', view: opts.view });
  return { data: { gpu: (d) => (d.present ? m.set(d.pct, d.history, d.mem ? bytes(d.mem).join(' ') : '') : m.none('Not available')) } };
}

export function battery(node) {
  const m = meter(node, { label: 'Battery', view: 'bar' });
  const left = (s) => `${Math.floor(s / 3600)} h ${Math.floor((s % 3600) / 60)} min left`;
  return {
    data: {
      battery: (d) => {
        if (!d.present) return m.none('No battery');
        m.set(d.pct, [], d.charging ? 'Charging' : d.plugged ? 'Plugged in' : d.left ? left(d.left) : '');
      },
    },
  };
}

export function drives(node, { opts }) {
  node.classList.add('list');
  return {
    data: {
      drives({ drives: all }) {
        const show = opts.drive === 'all' ? all : all.filter((d) => d.letter === opts.drive);
        node.replaceChildren(...(show.length ? show.map((d) => {
          const b = bar();
          b.set(100 * (1 - d.free / d.total));
          return el('div', { class: 'drive' },
            el('div', { class: 'row' },
              el('span', { class: 'label' }, `${d.letter} ${d.label}`.trim()),
              el('span', { class: 'note strong' }, `${bytes(d.free).join(' ')} free`)),
            b.node);
        }) : [el('span', { class: 'empty' }, opts.drive === 'all' ? 'No drives found' : `${opts.drive} is not connected`)]));
      },
    },
  };
}

export function network(node, { opts }) {
  node.classList.add('net');
  const lanes = [['down', 'Download'], ['up', 'Upload']].filter(([k]) => opts.show === 'both' || opts.show === k).map(([key, label]) => {
    const value = el('div', { class: 'value' }, '–'), chart = spark(null);
    node.append(el('div', { class: `lane ${key}` },
      el('div', { class: 'lane-text' }, el('span', { class: 'label' }, icon(key), label), value), chart.node));
    return { key, value, chart };
  });
  return {
    data: {
      network(d) {
        for (const { key, value, chart } of lanes) {
          value.replaceChildren(...(d.connected ? big(...rate(d[key], opts.unit)) : [el('span', { class: 'empty' }, 'Offline')]));
          chart.set(d[`${key}History`]);
        }
      },
    },
  };
}

export function processes(node, { opts }) {
  const rows = el('div', { class: 'procs' });
  node.append(el('div', { class: 'row' }, el('span', { class: 'label' }, 'Top processes'), el('span', { class: 'note' }, opts.sort === 'cpu' ? 'CPU' : 'Memory')), rows);
  return {
    data: {
      processes(d) {
        const list = d[opts.sort], top = Math.max(list[0]?.[opts.sort] ?? 0, opts.sort === 'cpu' ? 5 : 1);
        rows.replaceChildren(...list.map((p) => el('div', { class: 'proc', style: { '--share': `${(100 * p[opts.sort]) / top}%` } },
          el('span', { class: 'proc-name' }, p.name),
          el('span', { class: 'proc-val' }, opts.sort === 'cpu' ? `${p.cpu.toFixed(1)}%` : bytes(p.mem).join(' ')))));
      },
    },
  };
}

export function bin(node, { act }) {
  const value = el('div', { class: 'value' }, '–'), note = el('span', { class: 'note' });
  const empty = el('button', { class: 'pill', type: 'button', onclick: () => act('emptyBin') }, 'Empty');
  node.classList.add('bin');
  node.append(
    el('button', { class: 'bin-open', type: 'button', title: 'Open recycle bin', onclick: () => act('openBin') },
      icon('trash', 'bin-icon'), el('span', { class: 'bin-text' }, value, note)),
    empty);
  return {
    data: {
      bin(d) {
        value.textContent = d.items ? `${d.items} ${d.items === 1 ? 'item' : 'items'}` : 'Bin is empty';
        note.textContent = d.items ? bytes(d.size).join(' ') : '';
        empty.hidden = !d.items;
      },
    },
  };
}
