import {
  BrowserWindow, Menu, Notification, Tray, app, dialog, ipcMain, nativeImage, nativeTheme, net, powerMonitor, protocol, safeStorage, screen, session, shell,
} from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { advance, nextAt } from '../shared/alarms.js';
import { CATALOG, defaultOpts } from '../shared/catalog.js';
import { Mail, PROVIDERS } from './mail.js';
import { Media } from './media.js';
import { Model } from './model.js';
import * as native from './native.js';
import { Sources } from './sources.js';
import { Store } from './store.js';
import { searchCity, weatherSource } from './weather.js';

const APP_ID = 'com.rightcast.app';
const SRC = path.join(import.meta.dirname, '..');
const ASSETS = path.join(SRC, '..', 'assets');
const PRELOAD = path.join(SRC, 'preload.cjs');
const AUTOSTART_ARGS = ['--autostart'];

if (process.env.RIGHTCAST_DATA) app.setPath('userData', process.env.RIGHTCAST_DATA);
app.setAppUserModelId(APP_ID);
protocol.registerSchemesAsPrivileged([{ scheme: 'rc', privileges: { standard: true, secure: true, supportFetchAPI: true } }]);

if (!app.requestSingleInstanceLock()) app.quit(); else app.whenReady().then(start);

let store, model, sources, media, mail, tray, manager = null, ringer = null;
let editing = false, selected = null, hidden = false, quitting = false, paused = false;
const overlays = new Map(); // display id -> BrowserWindow
const timers = new Map(); // timer widget id -> timeout
let ringing = [], alarmTimer, ringLimit; // Alarms going off now: [{widget, id, time, label}]

// ---- Displays ---------------------------------------------------------------

function displays() {
  const primary = screen.getPrimaryDisplay().id;
  const label = (d, i) => d.label || `Screen ${i + 1}`;
  return screen.getAllDisplays().map((d, i) => {
    const a = d.workArea;
    // A window covering a whole screen makes Windows think a full-screen app is
    // running (and silences notifications), so leave one pixel when there is no taskbar.
    const height = a.height === d.bounds.height && a.width === d.bounds.width ? a.height - 1 : a.height;
    return { id: String(d.id), x: a.x, y: a.y, width: a.width, height, primary: d.id === primary, label: label(d, i) };
  });
}

// ---- Windows ----------------------------------------------------------------

const webPreferences = { preload: PRELOAD, sandbox: true, contextIsolation: true, nodeIntegration: false, spellcheck: false };

function createOverlay(d) {
  const win = new BrowserWindow({
    x: d.x, y: d.y, width: d.width, height: d.height,
    show: false, frame: false, transparent: true, backgroundColor: '#00000000', hasShadow: false, thickFrame: false, roundedCorners: false,
    resizable: false, movable: false, minimizable: false, maximizable: false, fullscreenable: false,
    skipTaskbar: true, focusable: false, type: 'toolbar', title: 'Rightcast widgets', webPreferences,
  });
  overlays.set(d.id, win);
  win.setBounds({ x: d.x, y: d.y, width: d.width, height: d.height });
  win.loadURL('rc://app/ui/overlay.html');
  win.on('blur', () => { if (!editing && !win.isDestroyed()) win.setFocusable(false); });
  win.webContents.on('render-process-gone', () => { if (!win.isDestroyed()) win.destroy(); });
  win.on('closed', () => {
    if (overlays.get(d.id) === win) overlays.delete(d.id);
    // Explorer restarting takes desktop-pinned windows down with it. Bring them back.
    if (!quitting) setTimeout(syncOverlays, 1500);
  });
  return win;
}

/** Makes the overlay windows match the displays, the widgets and the current mode. */
function syncOverlays() {
  if (quitting) return;
  const all = displays(), placed = model.placed();
  for (const [id, win] of [...overlays]) {
    const d = all.find((v) => v.id === id);
    if (!d || (!editing && !placed.some((w) => w.displayId === id))) {
      overlays.delete(id);
      win.destroy();
    }
  }
  for (const d of all) {
    let win = overlays.get(d.id);
    if (!win) {
      if (editing || placed.some((w) => w.displayId === d.id)) createOverlay(d);
      continue; // Shown once its page reports in.
    }
    const b = win.getBounds();
    if (b.x !== d.x || b.y !== d.y || b.width !== d.width || b.height !== d.height) {
      win.setBounds({ x: d.x, y: d.y, width: d.width, height: d.height });
    }
    if (win.ready) dress(win, placed.filter((w) => w.displayId === d.id));
  }
}

/** Normal mode: only the widgets themselves exist for the mouse. Edit mode: the whole screen does. */
function dress(win, widgets) {
  if (hidden && !editing) { win.hide(); return; }
  if (editing) {
    win.setShape([]);
    win.setFocusable(true);
    win.setSkipTaskbar(true);
    win.setAlwaysOnTop(true, 'floating');
    if (!win.isVisible()) win.showInactive();
  } else {
    win.setAlwaysOnTop(false);
    if (!win.typing) win.setFocusable(false);
    win.setShape(widgets.map(({ x, y, w, h }) => ({ x: Math.round(x), y: Math.round(y), width: Math.round(w), height: Math.round(h) })));
    if (!win.isVisible()) win.showInactive();
    native.pinToDesktop(win);
  }
}

function sinkOverlays() {
  if (editing) return;
  for (const win of overlays.values()) if (win.ready && win.isVisible()) native.pinToDesktop(win);
}

function openManager(page) {
  if (manager) {
    if (manager.isMinimized()) manager.restore();
    manager.show();
    manager.focus();
    if (page) manager.webContents.send('page', page);
    return;
  }
  const dark = isDark();
  manager = new BrowserWindow({
    width: 1080, height: 760, minWidth: 760, minHeight: 520, show: false, title: 'Rightcast',
    icon: path.join(ASSETS, 'icon.png'), backgroundColor: dark ? '#141518' : '#f4f4f2',
    titleBarStyle: 'hidden', titleBarOverlay: overlayColors(), webPreferences,
  });
  manager.loadURL(`rc://app/ui/manager.html#${page ?? 'widgets'}`);
  manager.once('ready-to-show', () => { manager.show(); manager.focus(); });
  manager.setAlwaysOnTop(editing, 'floating');
  manager.on('closed', () => { manager = null; updateSources(); });
  for (const e of ['minimize', 'restore', 'show', 'hide']) manager.on(e, updateSources);
}

const isDark = () => {
  const { theme } = model.data.settings;
  return theme === 'auto' ? nativeTheme.shouldUseDarkColors : theme === 'dark';
};
const overlayColors = () => ({ color: '#00000000', symbolColor: isDark() ? '#d8dade' : '#33353a', height: 44 });

// ---- State ------------------------------------------------------------------

const broadcast = (channel, ...args) => {
  for (const win of [...overlays.values(), manager]) if (win && !win.isDestroyed()) win.webContents.send(channel, ...args);
};

function viewState(win) {
  const me = [...overlays].find(([, w]) => w === win)?.[0] ?? null;
  return {
    me, editing, selected, hidden,
    dark: isDark(),
    locale: app.getSystemLocale(),
    settings: model.data.settings,
    widgets: model.placed(),
    states: model.data.states,
    displays: displays(),
    presets: model.data.presets.map((p) => ({ name: p.name, count: p.widgets.length })),
    canUndo: model.canUndo,
    accounts: mail.list(),
    autostart: autostart(),
    packaged: app.isPackaged,
    version: app.getVersion(),
  };
}

function pushState() {
  for (const win of [...overlays.values(), manager]) if (win && !win.isDestroyed()) win.webContents.send('state', viewState(win));
}

/** After any change: save it, show it, and adjust everything that depends on it. */
function changed() {
  if (selected && !model.find(selected)) selected = null;
  store.save();
  syncOverlays();
  pushState();
  updateSources();
  updateAlarms();
  buildTray();
}

function neededSources() {
  if (manager?.isVisible() && !manager.isMinimized()) return new Set(Object.values(CATALOG).flatMap((c) => c.sources));
  if (hidden && !editing) return new Set();
  return new Set(model.data.widgets.flatMap((w) => CATALOG[w.type].sources));
}

function updateSources() {
  if (quitting) return;
  const need = neededSources();
  media.setNeeded(need.delete('media') && !paused);
  sources.setNeeded(need);
}

const cities = () => {
  const seen = new Map();
  for (const w of model.data.widgets) if (w.type === 'weather' && w.opts.city) seen.set(`${w.opts.city.lat},${w.opts.city.lon}`, w.opts.city);
  return [...seen.values()];
};

// ---- Timers and alarms ------------------------------------------------------

function updateAlarms() {
  for (const t of timers.values()) clearTimeout(t);
  timers.clear();
  for (const w of model.data.widgets) {
    if (w.type !== 'timer') continue;
    const { endsAt } = model.data.states[w.id] ?? {};
    if (!Number.isFinite(endsAt) || endsAt <= Date.now()) continue;
    timers.set(w.id, setTimeout(() => {
      timers.delete(w.id);
      notify('Timer finished', 'Your time is up.');
    }, Math.min(endsAt - Date.now(), 2 ** 31 - 1)));
  }
  checkAlarms();
}

const notify = (title, body) => new Notification({ title, body, icon: path.join(ASSETS, 'icon.png') }).show();
const missedAlarm = (a) => notify('Missed alarm', [a.time, a.label].filter(Boolean).join(' '));

function setWidgetState(id, state) {
  model.saveState(id, state);
  store.save();
  for (const win of overlays.values()) win.webContents.send('widgetState', id, state);
}

/** Rings what is due, then waits for the next one. Looks again every 30 s in case the clock changes. */
function checkAlarms() {
  clearTimeout(alarmTimer);
  if (quitting) return;
  const now = Date.now(), due = [];
  let next = Infinity;
  for (const w of model.data.widgets) {
    if (w.type !== 'alarm') continue;
    const s = model.data.states[w.id] ?? {};
    const { alarms, ring, missed, changed } = advance(s.alarms, now);
    if (changed) setWidgetState(w.id, { ...s, alarms });
    due.push(...ring.map((a) => ({ widget: w.id, id: a.id, time: a.time, label: a.label })));
    missed.forEach(missedAlarm);
    next = Math.min(next, nextAt(alarms) ?? Infinity);
  }
  if (due.length) startRinging(due);
  if (next < Infinity) alarmTimer = setTimeout(checkAlarms, Math.max(1, Math.min(next - now, 30000)));
}

function ringView() {
  const w = model.find(ringing.at(-1)?.widget), s = model.data.settings;
  const { sound, snooze, hours } = { ...defaultOpts('alarm'), ...w?.opts };
  return { items: ringing, sound, snooze, hours, locale: app.getSystemLocale(), dark: isDark(), settings: { ...s, accent: w?.accent ?? s.accent } };
}

/** A small window above everything, because the widgets themselves are behind other windows. */
function startRinging(due) {
  ringing = [...ringing.filter((r) => !due.some((d) => d.widget === r.widget && d.id === r.id)), ...due];
  clearTimeout(ringLimit);
  ringLimit = setTimeout(() => { ringing.forEach(missedAlarm); stopRinging(); }, 10 * 60e3);
  if (ringer) { ringer.webContents.send('ring', ringView()); return; }
  const a = screen.getPrimaryDisplay().workArea, width = 380, height = 208;
  const win = new BrowserWindow({
    x: Math.round(a.x + (a.width - width) / 2), y: a.y + 32, width, height, show: false, frame: false, transparent: true, hasShadow: false, thickFrame: false,
    resizable: false, minimizable: false, maximizable: false, fullscreenable: false, skipTaskbar: true, title: 'Rightcast alarm',
    webPreferences: { ...webPreferences, autoplayPolicy: 'no-user-gesture-required', backgroundThrottling: false },
  });
  ringer = win;
  win.setAlwaysOnTop(true, 'screen-saver');
  win.loadURL('rc://app/ui/alarm.html');
  win.once('ready-to-show', () => win.showInactive()); // Never steals what you are typing.
  win.webContents.on('render-process-gone', () => { if (!win.isDestroyed()) win.destroy(); });
  win.on('closed', () => { if (ringer === win) { ringer = null; stopRinging(); } });
}

function stopRinging() {
  clearTimeout(ringLimit);
  ringing = [];
  const win = ringer;
  ringer = null;
  if (win && !win.isDestroyed()) win.destroy();
}

// ---- Windows integration ----------------------------------------------------

const loginOptions = { path: process.execPath, args: AUTOSTART_ARGS };
const autostart = () => app.isPackaged && app.getLoginItemSettings(loginOptions).openAtLogin;
function setAutostart(on) {
  if (app.isPackaged) app.setLoginItemSettings({ ...loginOptions, openAtLogin: Boolean(on) });
}

/** The Start menu entry. Windows also needs it, with our app id, to show notifications. */
function ensureShortcut() {
  if (!app.isPackaged || process.env.RIGHTCAST_DATA) return;
  const link = path.join(app.getPath('appData'), 'Microsoft', 'Windows', 'Start Menu', 'Programs', 'Rightcast.lnk');
  shell.writeShortcutLink(link, fs.existsSync(link) ? 'update' : 'create', {
    target: process.execPath, appUserModelId: APP_ID, description: 'Desktop widgets',
  });
}

function buildTray() {
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: 'Add widgets', click: () => openManager('widgets') },
    { label: 'Edit layout', click: () => setEditing(true) },
    { label: hidden ? 'Show widgets' : 'Hide widgets', click: () => actions.hide({ on: !hidden }) },
    {
      label: 'Layouts', enabled: model.data.presets.length > 0,
      submenu: model.data.presets.map((p) => ({ label: p.name.replaceAll('&', '&&'), click: () => actions.applyPreset({ name: p.name }) })),
    },
    { type: 'separator' },
    { label: 'Settings', click: () => openManager('settings') },
    { type: 'checkbox', label: 'Start with Windows', checked: autostart(), enabled: app.isPackaged, click: (i) => actions.autostart({ on: i.checked }) },
    { type: 'separator' },
    { label: 'Quit', click: () => app.quit() },
  ]));
}

function setEditing(on, id = null) {
  editing = on;
  selected = on ? id : null;
  if (on) hidden = false;
  for (const win of overlays.values()) win.typing = false;
  manager?.setAlwaysOnTop(on, 'floating');
  syncOverlays();
  pushState();
  updateSources();
  buildTray();
  if (on) {
    const at = model.placed().find((w) => w.id === id)?.displayId ?? displays().find((d) => d.primary)?.id;
    overlays.get(at)?.focus();
  }
}

// ---- Actions the pages can ask for ------------------------------------------

const actions = {
  ready(_p, win) {
    if (win !== manager) {
      win.ready = true;
      setTimeout(() => {
        if (win.isDestroyed()) return;
        syncOverlays();
        if (editing) win.focus();
      }, 60); // One frame to paint before it appears.
    }
    return { state: viewState(win), data: { ...sources.latest, media: media.latest } };
  },
  add({ type, displayId }) { const w = model.add(type, displayId); if (w) { if (editing) selected = w.id; changed(); } return w?.id; },
  duplicate({ id }) { const w = model.duplicate(id); if (w) { selected = w.id; changed(); } },
  place(p) { if (model.place(p)) changed(); },
  nextDisplay({ id }) { if (model.moveToNextDisplay(id)) changed(); },
  update(p) { if (model.update(p)) { changed(); if (p.opts?.city) sources.refresh('weather'); } },
  remove({ id }) { if (model.remove(id)) changed(); },
  undo() { if (model.undo()) changed(); },
  saveState({ id, state }, win) {
    if (!model.saveState(id, state)) return;
    store.save();
    updateAlarms();
    for (const w of overlays.values()) if (w !== win) w.webContents.send('widgetState', id, state);
  },
  ringing: () => ringView(),
  stopAlarm() { stopRinging(); },
  snoozeAlarm() {
    for (const r of ringing) {
      const s = model.data.states[r.widget], minutes = Number(model.find(r.widget)?.opts.snooze ?? 5);
      if (!s?.alarms?.some((a) => a.id === r.id)) continue; // Deleted while it rang.
      setWidgetState(r.widget, { ...s, alarms: s.alarms.map((a) => (a.id === r.id ? { ...a, snooze: Date.now() + minutes * 60e3 } : a)) });
    }
    stopRinging();
    checkAlarms();
  },

  async addAccount(p) {
    const r = await mail.add(p);
    if (r.ok) { pushState(); sources.refresh('mail'); }
    return r;
  },
  removeAccount({ id }) { mail.remove(id); pushState(); sources.refresh('mail'); },
  refreshMail() { mail.expire(); sources.refresh('mail'); },
  openMail({ account, uid }) { const url = mail.link(account, uid); if (url) shell.openExternal(url); },
  passwordHelp({ provider }) { if (Object.hasOwn(PROVIDERS, provider)) shell.openExternal(PROVIDERS[provider].help); },

  settings(patch) {
    model.settings(patch);
    manager?.setTitleBarOverlay(overlayColors());
    changed();
  },
  autostart({ on }) { setAutostart(on); pushState(); buildTray(); },
  hide({ on }) { hidden = Boolean(on); if (hidden) editing = false; syncOverlays(); pushState(); updateSources(); buildTray(); },
  savePreset({ name }) { const ok = model.savePreset(name); if (ok) changed(); return ok; },
  applyPreset({ name }) { if (model.applyPreset(name)) changed(); },
  deletePreset({ name }) { model.deletePreset(name); changed(); },

  edit({ on, id }) { setEditing(Boolean(on), id ?? null); },
  select({ id }) { selected = id; pushState(); },
  ghost(g, win) { for (const w of overlays.values()) if (w !== win) w.webContents.send('ghost', g); },
  openManager({ page }) { openManager(page); },

  /** Widgets normally never take focus. Typing in one is the exception. */
  typing({ on }, win) {
    win.typing = Boolean(on);
    if (editing) return;
    if (on) { win.setFocusable(true); win.setSkipTaskbar(true); win.focus(); } else win.setFocusable(false);
    native.pinToDesktop(win);
  },

  searchCity: ({ q }) => searchCity(String(q)),
  async pickFiles({ kind }, win) {
    const photos = kind === 'photos';
    const { canceled, filePaths } = await dialog.showOpenDialog(win, photos ? {
      title: 'Choose pictures', properties: ['openFile', 'multiSelections'], defaultPath: app.getPath('pictures'),
      filters: [{ name: 'Pictures', extensions: ['jpg', 'jpeg', 'png', 'webp', 'gif', 'bmp', 'avif'] }],
    } : {
      title: 'Choose apps or files', properties: ['openFile', 'multiSelections'],
      defaultPath: path.join(process.env.ProgramData ?? 'C:\\ProgramData', 'Microsoft', 'Windows', 'Start Menu', 'Programs'),
    });
    if (canceled) return [];
    return photos ? filePaths : filePaths.map((p) => ({ path: p, name: path.basename(p, path.extname(p)) }));
  },
  async appIcon({ path: file }) {
    let target = String(file);
    if (/\.lnk$/i.test(target)) {
      try { const t = shell.readShortcutLink(target).target; if (t && fs.existsSync(t)) target = t; } catch { /* use the link's own icon */ }
    }
    return (await app.getFileIcon(target, { size: 'large' })).toDataURL();
  },
  async launch({ id, index }) {
    const a = model.find(id)?.opts.apps?.[index];
    const error = a && await shell.openPath(a.path);
    if (error) dialog.showMessageBox({ type: 'warning', title: 'Rightcast', message: `Could not open ${a.name}`, detail: error });
  },
  media({ cmd }) { media.send(cmd); },
  openBin() { shell.openExternal('shell:RecycleBinFolder'); },
  async emptyBin() {
    const { items } = await native.recycleBin();
    if (!items) return;
    const { response } = await dialog.showMessageBox({
      type: 'warning', title: 'Rightcast', message: `Permanently delete ${items === 1 ? '1 item' : `${items} items`}?`,
      detail: 'This empties the recycle bin. It cannot be undone.', buttons: ['Empty bin', 'Cancel'], defaultId: 1, cancelId: 1, noLink: true,
    });
    if (response === 0) { await native.emptyRecycleBin(); sources.refresh('bin'); }
  },
};

ipcMain.handle('act', (e, name, payload) => {
  if (!e.senderFrame?.url.startsWith('rc://app/') || !Object.hasOwn(actions, name)) throw new Error(`Not allowed: ${name}`);
  return actions[name](payload ?? {}, BrowserWindow.fromWebContents(e.sender));
});

// ---- Start ------------------------------------------------------------------

/** rc://app/... serves our own pages. rc://photo/<widget>/<n> serves pictures the user picked. */
function serve(request) {
  const url = new URL(request.url);
  const missing = new Response('Not found', { status: 404 });
  if (url.host === 'photo') {
    const [, id, n] = url.pathname.split('/');
    const file = model.find(id)?.opts.files?.[Number(n)];
    return file ? net.fetch(pathToFileURL(file).href).catch(() => missing) : missing;
  }
  const file = path.normalize(path.join(SRC, decodeURIComponent(url.pathname)));
  const allowed = ['ui', 'shared'].some((d) => file.startsWith(path.join(SRC, d) + path.sep));
  return url.host === 'app' && allowed ? net.fetch(pathToFileURL(file).href).catch(() => missing) : missing;
}

function start() {
  store = new Store(app.getPath('userData'));
  model = new Model(store.data, displays);
  const firstRun = store.isNew;
  if (firstRun) {
    model.starter();
    store.save();
    setAutostart(true);
  }
  ensureShortcut();
  mail = new Mail(app.getPath('userData'), {
    encrypt: async (text) => (await safeStorage.encryptStringAsync(text)).toString('base64'),
    async decrypt(secret) {
      try { return (await safeStorage.decryptStringAsync(Buffer.from(secret, 'base64'))).result; } catch { throw Object.assign(new Error('The saved password cannot be read'), { undecryptable: true }); }
    },
  });

  protocol.handle('rc', serve);
  session.defaultSession.setPermissionRequestHandler((_wc, _perm, done) => done(false));
  app.on('web-contents-created', (_e, wc) => {
    wc.setWindowOpenHandler(() => ({ action: 'deny' }));
    wc.on('will-navigate', (e) => e.preventDefault());
  });
  Menu.setApplicationMenu(null);

  sources = new Sources((key, value) => broadcast('data', key, value), { weather: () => weatherSource(cities), mail: () => mail.source() });
  media = new Media((value) => broadcast('data', 'media', value));

  tray = new Tray(nativeImage.createFromPath(path.join(ASSETS, 'tray.png')));
  tray.setToolTip('Rightcast');
  tray.on('click', () => openManager());
  buildTray();

  syncOverlays();
  updateSources();
  updateAlarms();
  if (firstRun || !process.argv.includes('--autostart')) openManager();

  let pending;
  const refit = () => { clearTimeout(pending); pending = setTimeout(() => { syncOverlays(); pushState(); }, 500); };
  for (const e of ['display-added', 'display-removed', 'display-metrics-changed']) screen.on(e, refit);
  nativeTheme.on('updated', () => { manager?.setTitleBarOverlay(overlayColors()); pushState(); });

  const pause = (on) => () => { paused = on; sources.pause(on, []); updateSources(); };
  for (const e of ['lock-screen', 'suspend']) powerMonitor.on(e, pause(true));
  for (const e of ['unlock-screen', 'resume']) powerMonitor.on(e, pause(false));
  powerMonitor.on('resume', updateAlarms);

  // Undoing "Show desktop" leaves the widgets above some windows, so whenever the
  // active window changes, make sure they are at the back.
  let front = native.foreground(), ticks = 0;
  setInterval(() => {
    const now = native.foreground();
    if (now !== front || ++ticks % 20 === 0) sinkOverlays();
    front = now;
  }, 500);

  app.on('second-instance', () => openManager());
}

app.on('window-all-closed', () => { /* Keep running in the tray. */ });
app.on('before-quit', () => {
  quitting = true;
  clearTimeout(alarmTimer);
  store?.flush();
  media?.setNeeded(false);
  sources?.setNeeded([]);
});
