// Every widget type: what it is called, how big it is, which live data it needs,
// and which options the inspector shows. Sizes are multiples of the 16px grid.

const view = (def = 'graph') => ({
  key: 'view', label: 'View', type: 'select', default: def,
  choices: [['graph', 'Graph'], ['ring', 'Ring'], ['bar', 'Bar']],
});

export const GROUPS = ['System', 'Time', 'Everyday'];

export const CATALOG = {
  cpu: { name: 'CPU', group: 'System', desc: 'Processor load', w: 192, h: 128, min: [112, 96], sources: ['cpu'], options: [view()] },
  ram: { name: 'Memory', group: 'System', desc: 'RAM in use', w: 192, h: 128, min: [112, 96], sources: ['ram'], options: [view()] },
  gpu: { name: 'GPU', group: 'System', desc: 'Graphics load and video memory', w: 192, h: 128, min: [112, 96], sources: ['gpu'], options: [view()] },
  drives: {
    name: 'Drives', group: 'System', desc: 'Free space on your drives', w: 256, h: 144, min: [128, 80], sources: ['drives'],
    options: [{ key: 'drive', label: 'Show', type: 'drive', default: 'all' }],
  },
  network: {
    name: 'Network', group: 'System', desc: 'Download and upload speed', w: 256, h: 144, min: [128, 96], sources: ['network'],
    options: [
      { key: 'show', label: 'Show', type: 'select', default: 'both', choices: [['both', 'Both'], ['down', 'Download'], ['up', 'Upload']] },
      { key: 'unit', label: 'Units', type: 'select', default: 'bytes', choices: [['bytes', 'MB/s'], ['bits', 'Mbit/s']] },
    ],
  },
  battery: { name: 'Battery', group: 'System', desc: 'Charge level', w: 192, h: 128, min: [112, 96], sources: ['battery'], options: [] },
  processes: {
    name: 'Top processes', group: 'System', desc: 'What is using your PC', w: 256, h: 208, min: [192, 112], sources: ['processes'],
    options: [{ key: 'sort', label: 'Sort by', type: 'select', default: 'cpu', choices: [['cpu', 'CPU'], ['mem', 'Memory']] }],
  },
  bin: { name: 'Recycle bin', group: 'System', desc: 'Open or empty the bin', w: 224, h: 96, min: [96, 80], sources: ['bin'], options: [] },

  clock: {
    name: 'Clock', group: 'Time', desc: 'Digital or analog', w: 320, h: 160, min: [128, 80], sources: [],
    options: [
      { key: 'face', label: 'Face', type: 'select', default: 'digital', choices: [['digital', 'Digital'], ['analog', 'Analog']] },
      { key: 'hours', label: 'Hours', type: 'select', default: 'auto', choices: [['auto', 'Auto'], ['24', '24h'], ['12', '12h']] },
      { key: 'seconds', label: 'Seconds', type: 'toggle', default: false },
      { key: 'date', label: 'Date', type: 'toggle', default: true },
    ],
  },
  date: { name: 'Date', group: 'Time', desc: 'Today at a glance', w: 160, h: 160, min: [112, 112], sources: [], options: [] },
  calendar: {
    name: 'Calendar', group: 'Time', desc: 'Month view', w: 272, h: 272, min: [208, 208], sources: [],
    options: [{ key: 'start', label: 'Week starts', type: 'select', default: 'auto', choices: [['auto', 'Auto'], ['1', 'Monday'], ['7', 'Sunday']] }],
  },
  world: {
    name: 'World clock', group: 'Time', desc: 'Time in other cities', w: 256, h: 176, min: [176, 80], sources: [],
    options: [{ key: 'zones', label: 'Cities', type: 'zones', default: ['Europe/London', 'America/New_York', 'Asia/Tokyo'] }],
  },
  countdown: {
    name: 'Countdown', group: 'Time', desc: 'Days until something', w: 208, h: 144, min: [128, 112], sources: [],
    options: [
      { key: 'title', label: 'Title', type: 'text', default: '', placeholder: 'New Year' },
      { key: 'date', label: 'Date', type: 'datetime', default: '' },
    ],
  },
  timer: { name: 'Timer', group: 'Time', desc: 'Focus and break timer', w: 224, h: 160, min: [192, 144], sources: [], options: [] },
  alarm: {
    name: 'Alarm', group: 'Time', desc: 'Wake-ups and reminders', w: 272, h: 224, min: [224, 192], sources: [],
    options: [
      { key: 'sound', label: 'Sound', type: 'select', default: 'chime', choices: [['chime', 'Chime'], ['beep', 'Beep'], ['none', 'Silent']] },
      { key: 'snooze', label: 'Snooze', type: 'select', default: '5', choices: [['5', '5 min'], ['10', '10 min'], ['15', '15 min']] },
      { key: 'hours', label: 'Hours', type: 'select', default: 'auto', choices: [['auto', 'Auto'], ['24', '24h'], ['12', '12h']] },
    ],
  },

  weather: {
    name: 'Weather', group: 'Everyday', desc: 'Now and the next days', w: 288, h: 192, min: [144, 112], sources: ['weather'],
    options: [
      { key: 'city', label: 'City', type: 'city', default: null },
      { key: 'unit', label: 'Units', type: 'select', default: 'c', choices: [['c', '°C'], ['f', '°F']] },
      { key: 'days', label: 'Forecast', type: 'toggle', default: true },
    ],
  },
  mail: {
    name: 'Email', group: 'Everyday', desc: 'Google and iCloud inbox', w: 320, h: 256, min: [208, 112], sources: ['mail'],
    options: [
      { key: 'account', label: 'Account', type: 'account', default: 'all' },
      { key: 'show', label: 'Show', type: 'select', default: 'all', choices: [['all', 'Latest'], ['unread', 'Unread only']] },
    ],
  },
  media: { name: 'Now playing', group: 'Everyday', desc: 'Music and video controls', w: 336, h: 128, min: [208, 96], sources: ['media'], options: [] },
  notes: { name: 'Notes', group: 'Everyday', desc: 'Type straight on the desktop', w: 256, h: 208, min: [144, 112], sources: [], options: [{ key: 'title', label: 'Title', type: 'text', default: '', placeholder: 'Notes' }] },
  todo: { name: 'To-do', group: 'Everyday', desc: 'A short list', w: 256, h: 256, min: [176, 144], sources: [], options: [{ key: 'title', label: 'Title', type: 'text', default: '', placeholder: 'To-do' }] },
  shortcuts: {
    name: 'Shortcuts', group: 'Everyday', desc: 'Launch your apps', w: 288, h: 96, min: [80, 80], sources: [],
    options: [
      { key: 'apps', label: 'Apps', type: 'apps', default: [] },
      { key: 'labels', label: 'Names', type: 'toggle', default: false },
    ],
  },
  photo: {
    name: 'Photo', group: 'Everyday', desc: 'One picture or a slideshow', w: 256, h: 192, min: [96, 96], sources: [],
    options: [
      { key: 'files', label: 'Pictures', type: 'photos', default: [] },
      { key: 'every', label: 'Change every', type: 'select', default: '300', choices: [['30', '30 sec'], ['300', '5 min'], ['3600', '1 hour'], ['86400', '1 day']] },
    ],
  },
  quote: {
    name: 'Quote', group: 'Everyday', desc: 'A new line each day, or your own', w: 320, h: 144, min: [192, 112], sources: [],
    options: [
      { key: 'text', label: 'Your text', type: 'text', default: '', placeholder: 'Leave empty for a daily quote' },
      { key: 'author', label: 'By', type: 'text', default: '', placeholder: 'Optional' },
    ],
  },
};

export const ACCENTS = ['#ff7a5c', '#f2b84b', '#7ccf8f', '#5cc8c2', '#6ea8ff', '#a98bff', '#f07bb0', '#b8bcc4'];
export const STYLES = [['glass', 'Glass'], ['solid', 'Solid'], ['clear', 'None']];

export const DEFAULT_SETTINGS = { theme: 'auto', accent: ACCENTS[0], style: 'glass', opacity: 0.72, radius: 20 };

export function defaultOpts(type) {
  return Object.fromEntries(CATALOG[type].options.map((o) => [o.key, structuredClone(o.default)]));
}
