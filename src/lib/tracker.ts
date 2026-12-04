/**
 * EspoCRM, as a provider of the tracker family (@webship.co/workspace-tracker): the cases of an EspoCRM site, through
 * EspoCRM's own REST API (part of its free core), as an API user with HMAC. Each request is signed with the API user's
 * secret key (EspoCRM's own scheme: the method and the path, HMAC-SHA256); the secret never travels and is never on a
 * command line: the request goes through curl with its headers in a file only this user reads, removed after.
 *
 * `cmd-tools-espocrm-cli.sh <site> --connect <user name>` makes the API user of a person of a site this workspace built
 * ("api-<user name>", the person's roles and teams), so EspoCRM lets it see and do what the person may. A site outside
 * the workspace works too, with an explicit address and an API user the person made there (HMAC), its key and secret
 * written into the settings by the person. Writes show the API user as their author: EspoCRM signs a request as the API
 * user, not as the person.
 *
 * A scope is a team, by its name ("Support"); an item is a case, by its number ("12"), the same on the whole site.
 *
 * Reads: the open cases of the team (not Closed, Rejected or Duplicate), mine (assigned to the person), assigned to
 * someone, and a search (EspoCRM's own text filter); one case with its stream: its posts and its changes of status.
 * An item's state is its status (New and Assigned are open, Pending is work going on, the others are done).
 *
 * Standing: an administrator of the site is an owner, another user a member, a case without a user behind it (made
 * from an email, or by a portal user) outside, so the base keeps such a case analyze-only unless a person confirms.
 *
 * Writes, which the base offers only with writes on, each after a person's click: a comment is a POST on the case's
 * stream, a status, an assignee, and a new case in the team.
 */

import crypto from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';
import type { PluginApi } from '@webship.co/workspace-plugin-api';
import type { Person, TrackerItem, TrackerItemFull, TrackerProvider, TrackerScope, WriteResult } from '@webship.co/workspace-tracker';

/** A case: its number, with or without "#". */
export const ITEM_RE = /^#?([1-9][0-9]{0,9})$/;
/** A team's name, as a scope. */
const NAME_RE = /^[^\u0000-\u001f\u007f]{1,100}$/;
/** How long the API user, the person and a team's people are kept before they are asked again. */
const KEEP_MS = 5 * 60 * 1000;
/** EspoCRM's statuses of a case. */
export const STATUSES = ['New', 'Assigned', 'Pending', 'Closed', 'Rejected', 'Duplicate'];
/** The statuses of a case that is done. */
const DONE = ['Closed', 'Rejected', 'Duplicate'];

const configured = (v: unknown) => { const s = String(v == null ? '' : v).trim(); return s && s !== 'CHANGE_ME' ? s : ''; };

/** How a case's status reads: New and Assigned are open, Pending is work going on, Closed, Rejected and Duplicate are done. */
export function stateClassOf(status: unknown): TrackerItem['stateClass'] {
  const s = String(status || '');
  if (!s) return undefined;
  if (DONE.includes(s)) return 'done';
  return s === 'Pending' ? 'doing' : 'open';
}

/**
 * The header EspoCRM checks for an API user with HMAC: the key and the hex HMAC-SHA256, made with the secret, of the
 * method and the path under the API (`GET /Case`), base64.
 */
export function hmacHeader(apiKey: string, secretKey: string, method: string, route: string): string {
  const pathOnly = '/' + String(route).replace(/^\/+/, '').split('?')[0];
  const signature = crypto.createHmac('sha256', secretKey).update(`${method.toUpperCase()} ${pathOnly}`).digest('hex');
  return Buffer.from(`${apiKey}:${signature}`).toString('base64');
}

/** The standing of a user of the site's answer: an administrator is an owner, a regular user a member, a portal user outside. */
export function standingOf(user: any): Person['association'] {
  const t = String(user && user.type || '');
  if (t === 'admin' || t === 'super-admin') return 'owner';
  if (t === 'regular' || t === 'api') return 'member';
  if (t === 'portal') return 'outside';
  return 'unknown';
}

/** A case of the site's answer, as the base reads an item. */
export function itemOf(c: any, base: string): TrackerItem {
  const assignee = c && c.assignedUserName ? String(c.assignedUserName) : '';
  const teams = c && c.teamsNames && typeof c.teamsNames === 'object' ? Object.values(c.teamsNames).map(String) : [];
  return {
    id: String(c.number),
    title: String(c.name || ''),
    url: `${base}/#Case/view/${encodeURIComponent(String(c.id))}`,
    state: String(c.status || ''),
    stateClass: stateClassOf(c.status),
    assignees: assignee ? [assignee] : [],
    labels: [],
    ...(teams.length ? { column: teams.join(', ') } : {}),
    updated: c.modifiedAt ? String(c.modifiedAt) : undefined,
  };
}

/** A note of a case's stream as a comment of the base: a post, or a change of status. Others are left out. */
export function commentOf(n: any, people: Map<string, Person>): { author: Person; body: string; at: string } | null {
  const author = people.get(String(n.createdById || '')) || { name: String(n.createdByName || 'unknown'), association: 'unknown' as const };
  if (n.type === 'Post' && String(n.post || '').trim()) return { author, body: String(n.post).trim(), at: String(n.createdAt || '') };
  if (n.type === 'Status' && n.data && n.data.value) return { author, body: `(status) ${String(n.data.value)}`, at: String(n.createdAt || '') };
  return null;
}

export function espocrmTracker(api: PluginApi): TrackerProvider {
  const lib = api.lib;
  const settings = () => api.settings.read() || {};
  const base = () => configured(settings().url).replace(/\/+$/, '');
  const person = () => configured(settings().username);
  const apiKey = () => configured(settings().api_key);
  const secretKey = () => configured(settings().secret_key);

  // Who is asking: the site and the API user, so that what is kept follows a change of either.
  const asker = () => crypto.createHash('sha1').update(`${base()}\n${apiKey()}\n${person()}`).digest('hex').slice(0, 12);

  /** One call of the REST API, signed: the headers and the body in files only this user reads, removed after. */
  async function rest(method: string, route: string, body?: unknown): Promise<any> {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ws-espocrm-'));
    try {
      const h = path.join(dir, 'headers');
      fs.writeFileSync(h, `X-Hmac-Authorization: ${hmacHeader(apiKey(), secretKey(), method, route)}\nAccept: application/json\nContent-Type: application/json\n`, { mode: 0o600 });
      // -g: the brackets of EspoCRM's query parameters (where[0][type]) are the site's, not curl's globbing.
      const args = ['-sS', '-g', '-m', '30', '-X', method, '-w', '\n%{http_code}', '-H', `@${h}`];
      if (body !== undefined) {
        const b = path.join(dir, 'body.json');
        fs.writeFileSync(b, JSON.stringify(body), { mode: 0o600 });
        args.push('--data-binary', `@${b}`);
      }
      args.push(`${base()}/api/v1/${String(route).replace(/^\/+/, '')}`);
      const r = await lib.run('curl', args, process.env.HOME || '/', { timeoutMs: 40 * 1000, env: process.env });
      const out = String(r.stdout || '');
      const at = out.lastIndexOf('\n');
      const status = Number(out.slice(at + 1)) || 0;
      if (!status) throw new Error(lib.cliError(String(r.stderr || 'curl did not answer')));
      const text = at >= 0 ? out.slice(0, at) : out;
      let data: any = null;
      try { data = text.trim() ? JSON.parse(text) : {}; } catch (_) { data = null; }
      const where = String(route).split('?')[0];
      if (status === 401) throw new Error(`EspoCRM refused the API user (${status}): its key or secret is not the site's (connect again: the site's tool --connect <user name>)`);
      if (status === 403) throw new Error(`EspoCRM refused ${method} ${where} to this API user (${status}): its roles and teams do not allow it`);
      if (status === 404) throw new Error(`EspoCRM has no ${where} (${status})`);
      if (status < 200 || status >= 300 || data === null) throw new Error(`EspoCRM answered ${status} to ${method} ${where}`);
      return data;
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  }

  const kept = new Map<string, { at: number; value: unknown }>();
  async function keep<T>(what: string, make: () => Promise<T>): Promise<T> {
    const key = `${asker()}:${what}`;
    const hit = kept.get(key);
    if (hit && Date.now() - hit.at < KEEP_MS) return hit.value as T;
    const value = await make();
    kept.set(key, { at: Date.now(), value });
    return value;
  }

  const where = (i: number, type: string, attribute: string, value: string | string[]) => {
    const v = Array.isArray(value) ? value.map((x) => `&where[${i}][value][]=${encodeURIComponent(x)}`).join('') : `&where[${i}][value]=${encodeURIComponent(value)}`;
    return `&where[${i}][type]=${type}&where[${i}][attribute]=${attribute}${v}`;
  };
  /** The API user itself: its name and its teams (the person's). */
  const me = () => keep('me', async () => (await rest('GET', 'App/user')).user as { id: string; name: string; teamsIds?: string[]; teamsNames?: Record<string, string> });
  /** The person the API user stands for (settings: username): its id and name. */
  const personUser = () => keep('person', async () => {
    const p = person();
    if (!p) return null;
    const d = await rest('GET', `User?select=id,name,userName,type&maxSize=1${where(0, 'equals', 'userName', p)}`);
    return (d.list && d.list[0]) || null;
  });
  /** A team by its name, among the API user's. */
  async function teamOf(scope: TrackerScope): Promise<string> {
    const m = await me();
    const hit = Object.entries(m.teamsNames || {}).find(([, n]) => n === scope.id);
    if (!hit) throw new Error(`${scope.id} is not a team of this API user`);
    return hit[0];
  }
  /** The users of a team: id, name, user name, type. */
  const usersOf = (teamId: string) => keep(`users:${teamId}`, async () => ((await rest('GET', `User?select=id,name,userName,type&maxSize=200${where(0, 'linkedWith', 'teams', [teamId])}`)).list || []) as any[]);

  const failed = (e: unknown): WriteResult => ({ ok: false, error: String((e as Error).message || e) });
  const number = (id: string) => {
    const m = ITEM_RE.exec(String(id || '').trim());
    if (!m) throw new Error(`not a case: ${id}`);
    return m[1];
  };
  const SELECT = 'select=id,name,number,status,assignedUserId,assignedUserName,teamsIds,teamsNames,modifiedAt,createdById,createdByName,description';
  /** The case behind a number, checked to be in the scope's team. */
  async function caseIn(scope: TrackerScope, id: string): Promise<any> {
    const n = number(id);
    const d = await rest('GET', `Case?${SELECT}&maxSize=1${where(0, 'equals', 'number', n)}`);
    const c = d.list && d.list[0];
    if (!c) throw new Error(`#${n} is not a case this API user can open`);
    const team = await teamOf(scope);
    if (!(c.teamsIds || []).includes(team)) throw new Error(`#${n} is not a case of ${scope.id}`);
    return c;
  }
  const urlOfId = (cid: unknown) => `${base()}/#Case/view/${encodeURIComponent(String(cid))}`;
  /** A user by user name or name, among the users of the scope's team; "me" is the person. */
  async function userNamed(scope: TrackerScope, who: string): Promise<string> {
    const w = who.trim();
    if (w.toLowerCase() === 'me') {
      const p = await personUser();
      if (!p) throw new Error(`no person in ${api.settings.file} (username) to stand for "me"`);
      return String(p.id);
    }
    const found = (await usersOf(await teamOf(scope))).find((u) => String(u.userName).toLowerCase() === w.toLowerCase() || String(u.name).toLowerCase() === w.toLowerCase());
    if (!found) throw new Error(`${who} is not a user of ${scope.id}`);
    return String(found.id);
  }

  return {
    id: api.name,
    title: 'EspoCRM',
    label: 'ESPOCRM',
    noun: { one: 'case', many: 'cases' },
    capabilities: {
      views: ['open', 'mine', 'assigned', 'query'],
      comment: true, worklog: false, transition: true, labels: false, assign: true, create: true,
      request: 'none',
    },
    idPattern: ITEM_RE,
    tokenVariables: ['ESPOCRM_SECRET_KEY', 'ESPOCRM_API_KEY'],
    secret: () => secretKey(),
    ready: () => (!base() ? `no site address in ${api.settings.file} (url: the site's tool --connect <user name>, or the address of an EspoCRM site and its API user)`
      : !apiKey() || !secretKey() ? `no API user in ${api.settings.file} (api_key, secret_key: the site's tool --connect <user name>, or an API user with HMAC you made on the site)` : ''),
    // A workspace project has no team of its own: it remembers one, or the default is used.
    scopeOf: () => null,
    parseScope: (text) => {
      const t = String(text || '').trim();
      return NAME_RE.test(t) && base() ? { id: t, name: t, web: base() } : null;
    },
    urlOf: (_scope, id) => `${base()}/#Case?textFilter=${encodeURIComponent(String(id).replace(/^#/, ''))}`,
    account: async () => { try { return (await me()).name; } catch (_) { return ''; } },
    // The teams of the API user (the person's).
    scopes: async () => Object.values((await me()).teamsNames || {}).map(String).filter((n) => NAME_RE.test(n)).map((n) => ({ id: n, name: n, web: base() })),

    list: async (scope, q) => {
      const limit = Math.max(1, Math.min(q.limit, 100));
      const team = await teamOf(scope);
      let filter = where(0, 'linkedWith', 'teams', [team]);
      let i = 1;
      if (q.view === 'query') {
        const text = String(q.text || '').trim();
        const m = ITEM_RE.exec(text);
        filter += m ? where(i++, 'equals', 'number', m[1]) : `&textFilter=${encodeURIComponent(text)}`;
      } else {
        filter += where(i++, 'notIn', 'status', DONE);
        if (q.view === 'mine') {
          const p = await personUser();
          if (!p) return [];
          filter += where(i++, 'equals', 'assignedUserId', String(p.id));
        } else if (q.view === 'assigned') {
          if (!q.who) return [];
          filter += where(i++, 'equals', 'assignedUserId', await userNamed(scope, q.who));
        }
      }
      const d = await rest('GET', `Case?${SELECT}&maxSize=${limit}&orderBy=number&order=desc${filter}`);
      return ((d.list || []) as any[]).map((c) => itemOf(c, base()));
    },

    get: async (scope, id) => {
      const c = await caseIn(scope, id);
      const team = await teamOf(scope);
      const people = new Map<string, Person>();
      for (const u of await usersOf(team)) people.set(String(u.id), { name: String(u.name), association: standingOf(u) });
      const notes = ((await rest('GET', `Case/${encodeURIComponent(c.id)}/stream?maxSize=100`)).list || []) as any[];
      // The stream is newest first; the comments read oldest first.
      const comments = notes.slice().reverse().map((n) => commentOf(n, people)).filter((x): x is { author: Person; body: string; at: string } => !!x);
      const author: Person = c.createdById
        ? (people.get(String(c.createdById)) || { name: String(c.createdByName || 'unknown'), association: 'unknown' })
        : { name: 'nobody (made outside the CRM\'s users)', association: 'outside' };
      const lastPost = comments.slice().reverse().find((x) => x.author.association !== 'outside');
      const full: TrackerItemFull = {
        ...itemOf(c, base()),
        body: String(c.description || ''),
        author,
        ...(lastPost ? { lastEditor: lastPost.author } : {}),
        comments,
      };
      return full;
    },

    // A comment is a post on the case's stream, by the API user.
    comment: async (scope, id, markdown) => {
      try {
        const c = await caseIn(scope, id);
        await rest('POST', 'Note', { type: 'Post', parentType: 'Case', parentId: c.id, post: String(markdown || '') });
        return { ok: true, error: '', url: urlOfId(c.id) };
      } catch (e) { return failed(e); }
    },
    transitions: async (scope, id) => {
      const c = await caseIn(scope, id);
      return STATUSES.filter((s) => s !== String(c.status || '')).map((s) => ({ id: `status:${s}`, name: s }));
    },
    transition: async (scope, id, to) => {
      try {
        const m = /^status:([A-Za-z]+)$/.exec(String(to));
        if (!m || !STATUSES.includes(m[1])) return { ok: false, error: `not a status of a case: ${to}` };
        const c = await caseIn(scope, id);
        await rest('PUT', `Case/${encodeURIComponent(c.id)}`, { status: m[1] });
        return { ok: true, error: '', url: urlOfId(c.id) };
      } catch (e) { return failed(e); }
    },
    assign: async (scope, id, who) => {
      try {
        const c = await caseIn(scope, id);
        await rest('PUT', `Case/${encodeURIComponent(c.id)}`, { assignedUserId: await userNamed(scope, who) });
        return { ok: true, error: '', url: urlOfId(c.id) };
      } catch (e) { return failed(e); }
    },
    create: async (scope, item) => {
      try {
        const team = await teamOf(scope);
        const made = await rest('POST', 'Case', { name: String(item.title || ''), description: String(item.body || ''), teamsIds: [team] });
        // The site's answer to the POST carries no number (its database gives it): read the case back for it.
        const read = made && made.id ? await rest('GET', `Case/${encodeURIComponent(made.id)}`) : null;
        const n = read && read.number != null ? String(read.number) : '';
        return n ? { ok: true, error: '', url: urlOfId(made.id), id: n } : { ok: false, error: 'EspoCRM made no case (its answer had no number)' };
      } catch (e) { return failed(e); }
    },
  };
}
