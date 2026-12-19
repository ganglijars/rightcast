// The few Windows calls Node and Electron do not offer.
import koffi from 'koffi';

const user32 = koffi.load('user32.dll');
const kernel32 = koffi.load('kernel32.dll');
const shell32 = koffi.load('shell32.dll');
const iphlp = koffi.load('iphlpapi.dll');
const pdh = koffi.load('pdh.dll');

const call = (fn, ...args) => new Promise((ok, fail) => fn.async(...args, (e, r) => (e ? fail(e) : ok(r))));

// ---- Window placement -------------------------------------------------------

const FindWindowW = user32.func('intptr_t __stdcall FindWindowW(str16 cls, str16 name)');
const GetWindow = user32.func('intptr_t __stdcall GetWindow(intptr_t h, uint32 cmd)');
const SetWindowLongPtrW = user32.func('intptr_t __stdcall SetWindowLongPtrW(intptr_t h, int index, intptr_t value)');
const SetWindowPos = user32.func('bool __stdcall SetWindowPos(intptr_t h, intptr_t after, int x, int y, int cx, int cy, uint32 flags)');
const GetForegroundWindow = user32.func('intptr_t __stdcall GetForegroundWindow()');

const GW_OWNER = 4, GWLP_HWNDPARENT = -8, HWND_BOTTOM = 1;
const NOSIZE_NOMOVE_NOACTIVATE = 0x13;
const handle = (win) => win.getNativeWindowHandle().readBigInt64LE();

/** Ties a window to the desktop, so "Show desktop" keeps it visible, and puts it behind everything else. */
export function pinToDesktop(win) {
  const h = handle(win);
  const progman = FindWindowW('Progman', null);
  if (progman && BigInt(GetWindow(h, GW_OWNER)) !== BigInt(progman)) SetWindowLongPtrW(h, GWLP_HWNDPARENT, progman);
  SetWindowPos(h, HWND_BOTTOM, 0, 0, 0, 0, NOSIZE_NOMOVE_NOACTIVATE);
}

export const foreground = () => BigInt(GetForegroundWindow());

// ---- Performance counters ---------------------------------------------------

const PdhOpenQueryW = pdh.func('uint32 __stdcall PdhOpenQueryW(void *src, uintptr_t user, _Out_ intptr_t *query)');
const PdhAddEnglishCounterW = pdh.func('uint32 __stdcall PdhAddEnglishCounterW(intptr_t query, str16 path, uintptr_t user, _Out_ intptr_t *counter)');
const PdhCollectQueryData = pdh.func('uint32 __stdcall PdhCollectQueryData(intptr_t query)');
const PdhCloseQuery = pdh.func('uint32 __stdcall PdhCloseQuery(intptr_t query)');
const PdhGetFormattedCounterArrayW = pdh.func('uint32 __stdcall PdhGetFormattedCounterArrayW(intptr_t counter, uint32 fmt, _Inout_ uint32 *size, _Out_ uint32 *count, void *buf)');
koffi.struct('PdhItem', { name: 'str16', status: 'uint32', value: 'double' });

const FMT_DOUBLE_NOCAP = 0x8200, MORE_DATA = 0x800007d2;

/** A set of wildcard counters, read together. Rates need two collections before they mean anything. */
export class Counters {
  #query; #counters = {};

  constructor(paths) {
    const q = [0];
    if (PdhOpenQueryW(null, 0, q)) throw new Error('Performance counters unavailable');
    this.#query = q[0];
    for (const [key, p] of Object.entries(paths)) {
      const c = [0];
      if (PdhAddEnglishCounterW(this.#query, p, 0, c) === 0) this.#counters[key] = c[0];
    }
  }

  collect() { return call(PdhCollectQueryData, this.#query); }

  /** Items as [{name, value}], or null when this PC does not have the counter. */
  read(key) {
    const counter = this.#counters[key];
    if (counter === undefined) return null;
    const size = [0], count = [0];
    if (PdhGetFormattedCounterArrayW(counter, FMT_DOUBLE_NOCAP, size, count, null) !== MORE_DATA) return null;
    const buf = koffi.alloc('uint8', size[0]);
    try {
      if (PdhGetFormattedCounterArrayW(counter, FMT_DOUBLE_NOCAP, size, count, buf) !== 0) return null;
      return koffi.decode(buf, koffi.array('PdhItem', count[0])).filter((i) => i.status <= 1);
    } finally {
      koffi.free(buf);
    }
  }

  close() { PdhCloseQuery(this.#query); }
}

// ---- Network ----------------------------------------------------------------

const GetIfTable2 = iphlp.func('uint32 __stdcall GetIfTable2(_Out_ void **table)');
const FreeMibTable = iphlp.func('void __stdcall FreeMibTable(void *table)');

// Offsets inside MIB_IF_ROW2 (x64).
const ROW = 1352, FLAGS = 1152, OPER_STATUS = 1156, IN_OCTETS = 1208, OUT_OCTETS = 1280;

/** Total bytes in and out over the physical network adapters that are connected. */
export function networkTotals() {
  const out = [null];
  if (GetIfTable2(out) !== 0) return null;
  try {
    const n = koffi.decode(out[0], 'uint32');
    const raw = Buffer.from(koffi.decode(out[0], koffi.array('uint8', 8 + n * ROW)));
    let down = 0, up = 0, count = 0;
    for (let i = 0; i < n; i++) {
      const o = 8 + i * ROW;
      const hardware = raw[o + FLAGS] & 1, filter = raw[o + FLAGS] & 2;
      if (!hardware || filter || raw.readUInt32LE(o + OPER_STATUS) !== 1) continue;
      down += Number(raw.readBigUInt64LE(o + IN_OCTETS));
      up += Number(raw.readBigUInt64LE(o + OUT_OCTETS));
      count++;
    }
    return { down, up, count };
  } finally {
    FreeMibTable(out[0]);
  }
}

// ---- Drives, battery, recycle bin -------------------------------------------

const GetLogicalDrives = kernel32.func('uint32 __stdcall GetLogicalDrives()');
const GetDriveTypeW = kernel32.func('uint32 __stdcall GetDriveTypeW(str16 root)');
const GetVolumeInformationW = kernel32.func('bool __stdcall GetVolumeInformationW(str16 root, void *name, uint32 nameLen, void *serial, void *maxLen, void *flags, void *fs, uint32 fsLen)');
const GetSystemPowerStatus = kernel32.func('bool __stdcall GetSystemPowerStatus(void *status)');
const SHQueryRecycleBinW = shell32.func('int32 __stdcall SHQueryRecycleBinW(str16 root, void *info)');
const SHEmptyRecycleBinW = shell32.func('int32 __stdcall SHEmptyRecycleBinW(intptr_t owner, str16 root, uint32 flags)');

/** Letters of fixed and removable drives, e.g. ['C:', 'D:']. */
export function driveLetters() {
  const mask = GetLogicalDrives();
  return Array.from({ length: 26 }, (_, i) => i)
    .filter((i) => mask & (1 << i))
    .map((i) => `${String.fromCharCode(65 + i)}:`)
    .filter((d) => [2, 3].includes(GetDriveTypeW(`${d}\\`)));
}

export async function driveLabel(letter) {
  const buf = Buffer.alloc(522);
  const ok = await call(GetVolumeInformationW, `${letter}\\`, buf, 261, null, null, null, null, 0);
  return ok ? buf.toString('utf16le').split('\0')[0] : '';
}

export function battery() {
  const b = Buffer.alloc(12);
  if (!GetSystemPowerStatus(b)) return { present: false };
  const [ac, flag, pct] = b;
  if (flag === 255 || flag & 128 || pct === 255) return { present: false };
  const left = b.readUInt32LE(4);
  return { present: true, pct, plugged: ac === 1, charging: Boolean(flag & 8), left: left === 0xffffffff ? null : left };
}

export async function recycleBin() {
  const b = Buffer.alloc(24);
  b.writeUInt32LE(24, 0);
  if ((await call(SHQueryRecycleBinW, null, b)) !== 0) return { size: 0, items: 0 };
  return { size: Number(b.readBigInt64LE(8)), items: Number(b.readBigInt64LE(16)) };
}

/** Empties the bin without prompting. The caller asks first. */
export const emptyRecycleBin = () => call(SHEmptyRecycleBinW, 0, null, 7);
