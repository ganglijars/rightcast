// Reads Google and iCloud inboxes over IMAP with an app password. Read-only: the
// mailbox is opened for examining, so nothing is ever marked as read or changed.
// Accounts live in accounts.json, passwords encrypted for this Windows user. They
// are never sent to the pages.
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const FRESH = 2 * 60e3, RETRY = 60e3, RETRY_AUTH = 60 * 60e3; // Repeated bad sign-ins can lock an account.
const LIMIT = 45e3, SHOWN = 15;

export const PROVIDERS = {
  google: {
    name: 'Google', host: 'imap.gmail.com', help: 'https://myaccount.google.com/apppasswords',
    users: (email) => [email],
    link: (email, m) => `https://mail.google.com/mail/?authuser=${encodeURIComponent(email)}`
      + (m?.messageId ? `#search/${encodeURIComponent(`rfc822msgid:${m.messageId.replace(/^<|>$/g, '')}`)}` : '#inbox'),
  },
  icloud: {
    name: 'iCloud', host: 'imap.mail.me.com', help: 'https://account.apple.com/account/manage',
    // Apple wants the part before the @, but the full address for some accounts.
    users: (email) => (/@(icloud|me|mac)\.com$/i.test(email) ? [email.split('@')[0], email] : [email]),
    link: () => 'https://www.icloud.com/mail/',
  },
};

const row = (m) => {
  const from = m.envelope?.from?.[0];
  return {
    uid: m.uid,
    from: from?.name || from?.address || 'Unknown sender',
    subject: m.envelope?.subject || '(no subject)',
    at: new Date(m.internalDate ?? m.envelope?.date ?? 0).getTime() || 0,
    unread: !m.flags?.has('\\Seen'),
    messageId: m.envelope?.messageId ?? '',
  };
};

/** "auth" when the server refuses the password, "network" for anything that may pass by itself. */
export function problem(e) {
  const busy = ['UNAVAILABLE', 'LIMIT', 'OVERQUOTA', 'INUSE', 'SERVERBUG'].includes(e?.serverResponseCode);
  return e?.authenticationFailed && !busy ? 'auth' : 'network';
}

export async function readInbox({ host, port = 993, secure = true }, user, pass) {
  const { ImapFlow } = await import('imapflow'); // Only loaded by people who use it.
  const client = new ImapFlow({
    host, port, secure, auth: { user, pass }, logger: false, disableAutoIdle: true,
    connectionTimeout: 15e3, greetingTimeout: 15e3, socketTimeout: 30e3,
  });
  client.on('error', () => { /* The call in progress fails too, and reports it. */ });
  const limit = setTimeout(() => client.close(), LIMIT);
  try {
    await client.connect();
    const box = await client.mailboxOpen('INBOX', { readOnly: true });
    if (!box.exists) return { unread: 0, recent: [], unreadRecent: [] };
    const unseen = await client.search({ seen: false }, { uid: true });
    if (!unseen) throw new Error('The server did not answer the search');
    const load = async (range, options) => {
      const rows = [];
      for await (const m of client.fetch(range, { uid: true, flags: true, envelope: true, internalDate: true }, options)) rows.push(row(m));
      return rows.sort((a, b) => b.at - a.at || b.uid - a.uid);
    };
    const recent = await load(`${Math.max(1, box.exists - SHOWN + 1)}:*`);
    const last = unseen.sort((a, b) => a - b).slice(-SHOWN);
    return { unread: unseen.length, recent, unreadRecent: last.length ? await load(last.join(','), { uid: true }) : [] };
  } finally {
    clearTimeout(limit);
    await Promise.race([client.logout().catch(() => {}), new Promise((r) => { setTimeout(r, 2000); })]);
    client.close();
  }
}

export class Mail {
  #file; #crypt; #accounts = []; #cache = new Map(); #dirty = true; #read;

  /** crypt: {encrypt(text) -> base64, decrypt(base64) -> text}, both may be async. */
  constructor(dir, crypt, read = readInbox) {
    this.#file = path.join(dir, 'accounts.json');
    this.#crypt = crypt;
    this.#read = read;
    try {
      const raw = JSON.parse(fs.readFileSync(this.#file, 'utf8'));
      this.#accounts = raw.filter((a) => a && Object.hasOwn(PROVIDERS, a.provider) && ['id', 'email', 'user', 'secret'].every((k) => typeof a[k] === 'string'));
    } catch (e) {
      if (e.code !== 'ENOENT') console.error('Could not read the email accounts:', e.message);
    }
  }

  /** What the pages may know. */
  list() { return this.#accounts.map(({ id, provider, email }) => ({ id, provider, email })); }

  #save() {
    fs.mkdirSync(path.dirname(this.#file), { recursive: true });
    fs.writeFileSync(`${this.#file}.tmp`, JSON.stringify(this.#accounts, null, 2));
    fs.renameSync(`${this.#file}.tmp`, this.#file);
  }

  /** Signs in first and saves only what works. Returns {ok} or {error: 'email' | 'password' | 'auth' | 'network'}. */
  async add({ provider, email, password }) {
    if (!Object.hasOwn(PROVIDERS, provider)) return { error: 'email' };
    email = String(email ?? '').trim();
    const pass = String(password ?? '').replace(/\s/g, ''); // Google shows them in groups of four.
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { error: 'email' };
    if (!pass) return { error: 'password' };
    let error = 'auth';
    for (const user of PROVIDERS[provider].users(email)) {
      try {
        const inbox = await this.#read(PROVIDERS[provider], user, pass);
        const secret = await this.#crypt.encrypt(pass);
        const old = this.#accounts.find((a) => a.provider === provider && a.email.toLowerCase() === email.toLowerCase());
        const id = old?.id ?? randomUUID();
        this.#accounts = [...this.#accounts.filter((a) => a !== old), { id, provider, email, user, secret }];
        this.#save();
        this.#cache.set(id, { at: Date.now(), error: null, inbox });
        this.#dirty = true;
        return { ok: true };
      } catch (e) {
        error = problem(e);
        if (error !== 'auth') { console.error('Email sign-in:', e.message); break; }
      }
    }
    return { error };
  }

  remove(id) {
    this.#accounts = this.#accounts.filter((a) => a.id !== id);
    this.#cache.delete(id);
    this.#dirty = true;
    this.#save();
  }

  /** Check every inbox at the next read, unless it was only just done. */
  expire() { for (const c of this.#cache.values()) if (Date.now() - c.at > 5000) c.at = 0; }

  link(id, uid) {
    const a = this.#accounts.find((v) => v.id === id), inbox = this.#cache.get(id)?.inbox;
    return a ? PROVIDERS[a.provider].link(a.email, [...(inbox?.recent ?? []), ...(inbox?.unreadRecent ?? [])].find((m) => m.uid === uid)) : null;
  }

  source() {
    return {
      every: 15000,
      read: async () => {
        await Promise.all(this.#accounts.map(async (a) => {
          const hit = this.#cache.get(a.id);
          const wait = { auth: RETRY_AUTH, network: RETRY }[hit?.error] ?? FRESH;
          if (hit && Date.now() - hit.at < wait) return;
          let next;
          try {
            next = { error: null, inbox: await this.#read(PROVIDERS[a.provider], a.user, await this.#crypt.decrypt(a.secret)) };
          } catch (e) {
            next = { error: e?.undecryptable ? 'auth' : problem(e), inbox: hit?.inbox ?? null };
            console.error('Email:', e.message);
          }
          if (!this.#accounts.includes(a)) return; // Removed, or signed in again, meanwhile.
          this.#cache.set(a.id, { at: Date.now(), ...next });
          this.#dirty = true;
        }));
        if (!this.#dirty) return undefined;
        this.#dirty = false;
        return Object.fromEntries(this.#accounts.map((a) => {
          const { error = null, inbox = null } = this.#cache.get(a.id) ?? {};
          return [a.id, { error, ...inbox, loaded: Boolean(inbox) }];
        }));
      },
    };
  }
}
