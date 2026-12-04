import test from 'node:test';
import assert from 'node:assert';
import crypto from 'crypto';
import fs from 'fs';

import { espocrmTracker, hmacHeader, itemOf, stateClassOf, standingOf, commentOf, ITEM_RE } from '../src/lib/tracker';

const KEY = 'a1b2c3d4e5f60718293a4b5c6d7e8f90';
const SECRET = 'f0e1d2c3b4a5968778695a4b3c2d1e0f';
const BASE = 'https://crm.ddev.site';
const TEAMS = { 'team-support': 'Support', 'team-sales': 'Sales' };

/** The site, as its REST API answers: what each route returns, the requests it was sent, and its check of each signature. */
function site() {
  const sent: { method: string; route: string; body: any; headers: string; args: string[] }[] = [];
  const cases: Record<string, any> = {
    '12': { id: 'c12', number: 12, name: 'Exported reports have no date', status: 'New', assignedUserId: null, assignedUserName: null, teamsIds: ['team-support'], teamsNames: { 'team-support': 'Support' }, createdById: 'u-owner', createdByName: 'Owner Test', description: 'The CSV export has no date column.' },
    '15': { id: 'c15', number: 15, name: 'The release checklist of the site', status: 'Assigned', assignedUserId: 'u-sales', assignedUserName: 'Sales Test', teamsIds: ['team-sales'], teamsNames: { 'team-sales': 'Sales' }, createdById: 'u-owner', createdByName: 'Owner Test', description: '' },
  };
  const answer = (method: string, route: string, body: any): [number, any] => {
    const [p, q = ''] = route.split('?');
    const params = new URLSearchParams(q);
    if (p === 'App/user') return [200, { user: { id: 'u-api', name: 'api-developer', teamsIds: ['team-support'], teamsNames: { 'team-support': 'Support' } } }];
    if (p === 'User') {
      if (params.get('where[0][attribute]') === 'userName') return [200, { list: [{ id: 'u-dev', name: 'Developer Test', userName: 'developer', type: 'regular' }] }];
      return [200, { list: [{ id: 'u-owner', name: 'Owner Test', userName: 'owner', type: 'admin' }, { id: 'u-dev', name: 'Developer Test', userName: 'developer', type: 'regular' }, { id: 'u-viewer', name: 'Viewer Test', userName: 'viewer', type: 'regular' }] }];
    }
    if (p === 'Case' && method === 'GET') {
      const n = params.get('where[1][attribute]') === 'number' ? params.get('where[1][value]') : params.get('where[0][attribute]') === 'number' ? params.get('where[0][value]') : null;
      if (n) return [200, { list: cases[n] ? [cases[n]] : [] }];
      return [200, { list: [cases['12']] }];
    }
    if (p === 'Case' && method === 'POST') return [200, { id: 'c20', name: body.name }];
    if (p === 'Case/c20' && method === 'GET') return [200, { id: 'c20', number: 20, name: 'Webship test from the tracker' }];
    if (/^Case\/c12$/.test(p) && method === 'PUT') return [200, { id: 'c12' }];
    if (/^Case\/c12\/stream$/.test(p)) {
      return [200, { list: [
        { type: 'Status', data: { value: 'Pending' }, createdById: 'u-dev', createdByName: 'Developer Test', createdAt: '2026-12-04 10:02:00' },
        { type: 'Post', post: 'The session cookie is set too late.', createdById: 'u-owner', createdByName: 'Owner Test', createdAt: '2026-12-04 10:01:00' },
        { type: 'Assign', createdById: 'u-owner', createdByName: 'Owner Test', createdAt: '2026-12-04 10:00:30' },
        { type: 'Create', createdById: 'u-owner', createdByName: 'Owner Test', createdAt: '2026-12-04 10:00:00' },
      ] }];
    }
    if (p === 'Note' && method === 'POST') return [200, { id: 'n1' }];
    return [404, {}];
  };
  const lib = {
    ROOT: '/workspace',
    cliError: (s: string) => s,
    run: async (cmd: string, args: string[]) => {
      assert.strictEqual(cmd, 'curl');
      assert.ok(args.includes('-g'), 'curl does not glob the brackets of the query');
      const method = args[args.indexOf('-X') + 1];
      const headers = fs.readFileSync(args[args.indexOf('-H') + 1].slice(1), 'utf8');
      const mode = fs.statSync(args[args.indexOf('-H') + 1].slice(1)).mode & 0o777;
      assert.strictEqual(mode, 0o600, 'the headers file only for its owner');
      const bodyAt = args.indexOf('--data-binary');
      const body = bodyAt >= 0 ? JSON.parse(fs.readFileSync(args[bodyAt + 1].slice(1), 'utf8')) : undefined;
      const url = args[args.length - 1];
      assert.ok(url.startsWith(`${BASE}/api/v1/`), url);
      const route = url.slice(`${BASE}/api/v1/`.length);
      sent.push({ method, route, body, headers, args });
      // The site's own check: the key, and the hex HMAC-SHA256 of "METHOD /path" with the secret.
      const auth = /^X-Hmac-Authorization: (\S+)$/m.exec(headers);
      const [key, sig] = Buffer.from(auth ? auth[1] : '', 'base64').toString().split(':');
      const expected = crypto.createHmac('sha256', SECRET).update(`${method} /${route.split('?')[0]}`).digest('hex');
      if (key !== KEY || sig !== expected) return { ok: true, code: 0, stdout: '{}\n401', stderr: '' };
      const [status, data] = answer(method, route, body);
      return { ok: true, code: 0, stdout: `${JSON.stringify(data)}\n${status}`, stderr: '' };
    },
  };
  return { sent, lib };
}

function provider(over: Record<string, string> = {}) {
  const s = site();
  const settings = { site: 'dev/crm', url: BASE, username: 'developer', api_key: KEY, secret_key: SECRET, ...over };
  const api: any = { name: 'espocrm', lib: s.lib, settings: { read: () => settings, file: 'core/config/plugin.espocrm.settings.yml' } };
  return { p: espocrmTracker(api), sent: s.sent };
}
const SUPPORT = { id: 'Support', name: 'Support', web: BASE };

test('the HMAC header is EspoCRM\'s: the key and the hex HMAC-SHA256 of the method and the path, base64', () => {
  const h = hmacHeader(KEY, SECRET, 'get', 'Case?select=id');
  const [key, sig] = Buffer.from(h, 'base64').toString().split(':');
  assert.strictEqual(key, KEY);
  assert.strictEqual(sig, crypto.createHmac('sha256', SECRET).update('GET /Case').digest('hex'), 'the query is not signed');
});

test('a case\'s status reads open, doing or done; its number is its id; its page is under its record id', () => {
  assert.deepStrictEqual(['New', 'Assigned', 'Pending', 'Closed', 'Rejected', 'Duplicate'].map(stateClassOf), ['open', 'open', 'doing', 'done', 'done', 'done']);
  assert.ok(ITEM_RE.test('#12') && ITEM_RE.test('12') && !ITEM_RE.test('c12'));
  const i = itemOf({ id: 'c12', number: 12, name: 'X', status: 'New', assignedUserName: 'Developer Test', teamsNames: { t: 'Support' } }, BASE);
  assert.deepStrictEqual([i.id, i.url, i.assignees, i.column], ['12', `${BASE}/#Case/view/c12`, ['Developer Test'], 'Support']);
  assert.deepStrictEqual(['admin', 'regular', 'api', 'portal', ''].map((t) => standingOf({ type: t })), ['owner', 'member', 'member', 'outside', 'unknown']);
  assert.strictEqual(commentOf({ type: 'Assign' }, new Map()), null, 'only posts and changes of status are comments');
});

test('ready says what is missing; the secret is what the base checks a post for', () => {
  assert.match(provider({ url: 'CHANGE_ME' }).p.ready(), /no site address/);
  assert.match(provider({ secret_key: '' }).p.ready(), /no API user/);
  const { p } = provider();
  assert.strictEqual(p.ready(), '');
  assert.strictEqual(p.secret!(), SECRET);
  assert.strictEqual(p.label, 'ESPOCRM');
  assert.deepStrictEqual(p.noun, { one: 'case', many: 'cases' });
});

test('every request is signed; the secret is never on curl\'s command line; a site outside the workspace needs no site of it', async () => {
  const { p, sent } = provider({ site: '' });
  assert.strictEqual(await p.account(), 'api-developer');
  assert.deepStrictEqual((await p.scopes()).map((s) => s.id), ['Support']);
  for (const r of sent) {
    assert.ok(!r.args.join(' ').includes(SECRET), 'the secret is not on the command line');
    assert.ok(!r.headers.includes(SECRET), 'nor in the headers: only the signature travels');
  }
  const wrong = provider({ secret_key: 'not-the-secret' });
  assert.strictEqual(await wrong.p.account(), '', 'a wrong secret is refused by the site');
});

test('the lists: the team\'s open cases, mine (the person\'s), a search, a number', async () => {
  const { p, sent } = provider();
  const open = await p.list(SUPPORT, { view: 'open', limit: 20 } as any);
  assert.deepStrictEqual(open.map((i) => i.id), ['12']);
  let q = new URLSearchParams(sent[sent.length - 1].route.split('?')[1]);
  assert.deepStrictEqual([q.get('where[0][type]'), q.get('where[0][attribute]'), q.getAll('where[0][value][]')], ['linkedWith', 'teams', ['team-support']]);
  assert.deepStrictEqual([q.get('where[1][type]'), q.getAll('where[1][value][]')], ['notIn', ['Closed', 'Rejected', 'Duplicate']]);
  await p.list(SUPPORT, { view: 'mine', limit: 20 } as any);
  q = new URLSearchParams(sent[sent.length - 1].route.split('?')[1]);
  assert.deepStrictEqual([q.get('where[2][attribute]'), q.get('where[2][value]')], ['assignedUserId', 'u-dev'], 'mine is the person\'s');
  await p.list(SUPPORT, { view: 'query', text: 'export', limit: 20 } as any);
  q = new URLSearchParams(sent[sent.length - 1].route.split('?')[1]);
  assert.strictEqual(q.get('textFilter'), 'export', 'EspoCRM\'s own text filter');
  await assert.rejects(p.list({ id: 'Sales', name: 'Sales', web: BASE }, { view: 'open', limit: 5 } as any), /Sales is not a team of this API user/);
});

test('one case: its description, its author with its standing, its posts and changes of status oldest first', async () => {
  const { p } = provider();
  const c = await p.get(SUPPORT, '#12');
  assert.strictEqual(c.title, 'Exported reports have no date');
  assert.strictEqual(c.body, 'The CSV export has no date column.');
  assert.deepStrictEqual(c.author, { name: 'Owner Test', association: 'owner' });
  assert.deepStrictEqual(c.comments.map((x) => `${x.author.name}/${x.author.association}: ${x.body}`), [
    'Owner Test/owner: The session cookie is set too late.', 'Developer Test/member: (status) Pending']);
  assert.deepStrictEqual(c.lastEditor, { name: 'Developer Test', association: 'member' });
  await assert.rejects(p.get(SUPPORT, '15'), /#15 is not a case of Support/, 'a case of another team');
  await assert.rejects(p.get(SUPPORT, '99'), /#99 is not a case this API user can open/);
});

test('the writes: a post on the stream, a status, an assignee, a new case in the team', async () => {
  const { p, sent } = provider();
  assert.deepStrictEqual(await p.comment(SUPPORT, '12', 'Looked at it'), { ok: true, error: '', url: `${BASE}/#Case/view/c12` });
  assert.deepStrictEqual(sent[sent.length - 1].body, { type: 'Post', parentType: 'Case', parentId: 'c12', post: 'Looked at it' });
  assert.deepStrictEqual((await p.transitions(SUPPORT, '12')).map((t) => t.id), ['status:Assigned', 'status:Pending', 'status:Closed', 'status:Rejected', 'status:Duplicate']);
  assert.strictEqual((await p.transition(SUPPORT, '12', 'status:Closed')).ok, true);
  assert.deepStrictEqual([sent[sent.length - 1].method, sent[sent.length - 1].route, sent[sent.length - 1].body], ['PUT', 'Case/c12', { status: 'Closed' }]);
  assert.strictEqual((await p.transition(SUPPORT, '12', 'status:Open')).ok, false, 'not a status of a case');
  assert.strictEqual((await p.assign(SUPPORT, '12', 'Viewer Test')).ok, true);
  assert.deepStrictEqual(sent[sent.length - 1].body, { assignedUserId: 'u-viewer' });
  assert.strictEqual((await p.assign(SUPPORT, '12', 'me')).ok, true);
  assert.deepStrictEqual(sent[sent.length - 1].body, { assignedUserId: 'u-dev' }, 'me is the person');
  assert.match(String((await p.assign(SUPPORT, '12', 'Nobody Known')).error), /is not a user of Support/);
  const made = await p.create(SUPPORT, { title: 'Webship test from the tracker', body: 'Made by the provider.' } as any);
  assert.deepStrictEqual(made, { ok: true, error: '', url: `${BASE}/#Case/view/c20`, id: '20' });
  assert.deepStrictEqual(sent[sent.length - 2].body, { name: 'Webship test from the tracker', description: 'Made by the provider.', teamsIds: ['team-support'] });
  assert.deepStrictEqual([sent[sent.length - 1].method, sent[sent.length - 1].route], ['GET', 'Case/c20'], 'read back for its number');
});
