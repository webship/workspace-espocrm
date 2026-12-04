import test, { after } from 'node:test';
import assert from 'node:assert';
import fs from 'fs';
import path from 'path';
import os from 'os';
import { spawnSync } from 'child_process';

import { assistantContext, PLATFORM, COMMANDS, AGENTS, SKILLS, AI_COMMANDS, PROMPTS } from '../src/index';

// Compiled, these tests run from dist/tests, so the package root is one folder further up.
const PKG = fs.existsSync(path.join(__dirname, '..', 'package.json')) ? path.join(__dirname, '..') : path.join(__dirname, '..', '..');
const read = (f: string) => fs.readFileSync(path.join(PKG, f), 'utf8');
const pkg = JSON.parse(read('package.json'));
const manifest = pkg.workspacePlugin;
const FUN = read('scripts/functions/fun-espocrm.sh');
const SITE = read('scripts/espocrm-site.php');
const INSTALL = read('scripts/espocrm-install.php');
const FUNCTIONS = path.join(PKG, 'scripts/functions/fun-espocrm.sh');
const made: string[] = [];
after(() => { for (const d of made) fs.rmSync(d, { recursive: true, force: true }); });

/** A function of the builder's functions file, as written. */
const fn = (name: string) => FUN.slice(FUN.indexOf(`function ${name}()`), FUN.indexOf('\n}\n', FUN.indexOf(`function ${name}()`)) + 2);
/** A function of the site script, as written. */
const php = (name: string) => {
  const start = SITE.indexOf(`function ${name}(`);
  assert.ok(start > 0, `the site script has ${name}()`);
  return SITE.slice(start, SITE.indexOf('\n}\n', start) + 2);
};
/** A folder of its own for a test, removed after. */
const folder = () => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'espocrm-')); made.push(d); return d; };
/** Run bash with the builder's functions sourced. */
const bash = (script: string, cwd: string, env: NodeJS.ProcessEnv = {}) => {
  const r = spawnSync('bash', ['-c', `source "${FUNCTIONS}"\n${script}`], { cwd, encoding: 'utf8', env: { ...process.env, ...env } });
  return { status: r.status, out: (r.stdout || '') + (r.stderr || '') };
};

test('the manifest names the platform, and every file it names ships', () => {
  assert.strictEqual(manifest.name, PLATFORM);
  const named = [...manifest.commands.files, ...manifest.scripts.functions, ...manifest.scripts.args, ...manifest.scripts.machine,
    ...manifest.ai.agents, ...manifest.ai.skills, ...manifest.ai.commands, ...manifest.ai.prompts, ...manifest.features, manifest.settingsTemplate, manifest.labels];
  for (const f of named) assert.ok(fs.existsSync(path.join(PKG, f)), `${f} is in the package`);
  for (const f of named) assert.ok(pkg.files.includes(f.split('/')[0]), `${f} is published with the package`);
  assert.deepStrictEqual(manifest.commands.files.map((f: string) => path.basename(f)), COMMANDS);
  assert.deepStrictEqual(manifest.ai.agents.map((f: string) => path.basename(f, '.md')), AGENTS);
  assert.deepStrictEqual(manifest.ai.skills.map((f: string) => path.basename(f)), SKILLS);
  assert.deepStrictEqual(manifest.ai.commands.map((f: string) => path.basename(f, '.md')), AI_COMMANDS);
  assert.deepStrictEqual(manifest.ai.prompts.map((f: string) => path.basename(f, '.md')), PROMPTS);
  assert.deepStrictEqual(manifest.commands.types, ['sites'], 'the commands go to sites folders only');
  assert.deepStrictEqual(manifest.typeActions, { espocrm: ['sites', 'code'] }, 'the ESPOCRM menu on the rows of sites and code folders');
  assert.deepStrictEqual(manifest.scripts.machine.map((f: string) => path.basename(f)), ['espocrm-site.php', 'espocrm-install.php', 'site.feature']);
  assert.deepStrictEqual(manifest.features, ['features/espocrm.feature', 'features/espocrm-runtimes.feature']);
  assert.strictEqual(manifest.featuresSite, 'cmd-espocrm-project.sh ci-espocrm --install --add-users --sample-content --runtime docker', 'CI builds a site on Docker Compose for the features');
  assert.deepStrictEqual(pkg.dependencies, { '@webship.co/workspace-tracker': '^1.0.2' });
  assert.strictEqual(pkg.license, 'ISC');
  assert.ok(manifest.summary.length <= 160, 'the Settings row shows at most 160 characters');
});

test('every command finds the workspace by itself, names its folder, and sources its args from where the installer puts them', () => {
  for (const f of manifest.commands.files) {
    const src = read(f);
    assert.match(src, /^#!\/usr\/bin\/env bash/, `${f} is a bash script`);
    assert.match(src, /WORKSPACE_SCRIPTS="\$\{WORKSPACE_SCRIPTS:-\$\(cd "\$\(dirname "\$\{BASH_SOURCE\[0\]\}"\)\/\.\.\/core\/scripts" && pwd\)\}"/, `${f} locates the tooling from its own path`);
    assert.match(src, /workspace\.__WORKSPACE__\.settings\.yml/, `${f} loads the settings of the folder it is installed into`);
    assert.match(src, /source \$\{WORKSPACE_SCRIPTS\}\/plugins\/espocrm\/args\/arg-[a-z-]+\.sh \|\| exit 1 ;/, `${f} reads its arguments from the plugin's args`);
    const last = src.trim().split('\n').pop() as string;
    assert.match(FUN, new RegExp(`^function ${last.replace(/ ;$/, '')}\\(\\)`, 'm'), `${f} ends by calling a function the plugin defines`);
  }
  assert.match(read('commands/cmd-espocrm-project.sh'), /^# workspace-name: EspoCRM \(CRM\)$/m, 'the builder carries the name the Build list shows');
  assert.doesNotMatch(read('commands/cmd-tools-espocrm-cli.sh'), /^# workspace-name:/m, 'a tool is not a builder');
  assert.doesNotMatch(read('scripts/args/arg-espocrm-cli.sh'), /--work|--input/, 'the tracker works through the REST API, not through the tool');
});

test('every shell script parses', () => {
  for (const f of [...manifest.commands.files, ...manifest.scripts.functions, ...manifest.scripts.args]) {
    const r = spawnSync('bash', ['-n', path.join(PKG, f)], { encoding: 'utf8' });
    assert.strictEqual(r.status, 0, `${f}: ${r.stderr}`);
  }
});

const PHP = spawnSync('php', ['--version'], { encoding: 'utf8' }).status === 0;

test('the PHP scripts parse', { skip: PHP ? false : 'no php on this machine (the workspace runs PHP in containers only); the CI runner has one' }, () => {
  for (const f of ['scripts/espocrm-site.php', 'scripts/espocrm-install.php']) {
    const r = spawnSync('php', ['-l', path.join(PKG, f)], { encoding: 'utf8' });
    assert.strictEqual(r.status, 0, r.stdout + r.stderr);
  }
});

test('the release is pinned: its archive checked against the pinned sha256 before anything is unpacked', () => {
  assert.match(FUN, /^readonly ESPOCRM_RELEASE='10\.1\.5';$/m);
  assert.match(FUN, /^readonly ESPOCRM_SHA256='51e07fbe89d1ed2a449dfc11256bc07b7fecd4f98548aef7180cdd297e2b7d22';$/m);
  assert.match(FUN, /^readonly ESPOCRM_COMMIT='96fb77fa6014d5f53a0b729f37a8ef5bb4114c47';$/m, 'the tag commit the release was made from');
  assert.match(FUN, /^readonly ESPOCRM_ARCHIVE_URL="https:\/\/github\.com\/espocrm\/espocrm\/releases\/download\/\$\{ESPOCRM_RELEASE\}\/EspoCRM-\$\{ESPOCRM_RELEASE\}\.zip";$/m);
  const fetch = fn('espocrm_fetch');
  assert.match(fetch, /for i in 1 2 3 4 5 ; do/, 'with retries');
  assert.match(fetch, /--speed-limit 1000 --speed-time 60/, 'a stalled download is given up and tried again');
  assert.ok(fetch.indexOf('sha256sum') > 0 && fetch.indexOf('sha256sum') < fetch.indexOf('zipfile.ZipFile'), 'the checksum before the unpacking');
  assert.match(fetch, /if \[ "\$\(sha256sum "\$\{zip\}" \| cut -d' ' -f1\)" != "\$\{ESPOCRM_SHA256\}" \] ; then\n\s+rm -f "\$\{zip\}" ;/, 'another archive is removed, nothing unpacked');
  assert.match(fetch, /if not rel or '\.\.' in rel\.split\('\/'\) or rel\.startswith\('\/'\):/, 'no path of the archive leaves the folder');
  assert.match(fetch, /keep = \('data\/', 'custom\/'\)/, 'an upgrade keeps the site\'s data and customisations');
  const build = fn('espocrm_build');
  assert.ok(build.indexOf('espocrm_fetch') < build.indexOf('espocrm_install'), 'fetched and checked before it is installed');
  assert.ok(build.indexOf('This plugin builds EspoCRM ${ESPOCRM_RELEASE}, the release it pins') < build.indexOf('drop_database'), 'another release is refused before anything is changed');
});

test('a changed archive is refused, and nothing is unpacked', () => {
  const dir = folder();
  const fake = path.join(dir, 'curl');
  fs.writeFileSync(fake, '#!/bin/sh\nwhile [ "$1" != "-o" ] ; do shift ; done ; echo "not the release" > "$2"\n', { mode: 0o755 });
  const r = bash('espocrm_fetch "$PWD" ; echo "fetch: $?"', dir, { PATH: `${dir}:${process.env.PATH}` });
  assert.match(r.out, /is not the one this plugin pins/);
  assert.match(r.out, /^fetch: 1$/m);
  assert.ok(!fs.existsSync(path.join(dir, 'espocrm')), 'nothing unpacked');
  assert.ok(!fs.existsSync(path.join(dir, 'EspoCRM-10.1.5.zip')), 'the archive removed');
});

test('EspoCRM\'s own installer: its actions in its order, the answers in a 0600 file removed after, the password never on a command line', () => {
  const dir = folder();
  fs.mkdirSync(path.join(dir, 'espocrm', 'data'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'workspace-espocrm'));
  const script = [
    'account_name=webmaster ; account_pass="The.Secret-9"',
    // EspoCRM's installer in the web container, as it answers: each command kept, the answers file read as it is.
    `espocrm_exec() { printf '%s\\n' "$1" >> asked.txt ; a="\${1##* }" ; f="$(echo "$1" | awk '{print $4}')" ; cp "\${f#/var/www/html/}" "answers-seen.json" 2>/dev/null ; stat -c %a "\${f#/var/www/html/}" >> modes.txt ; [ "$a" = finish ] && echo "'isInstalled' => true," > espocrm/data/config-internal.php ; echo "ok $a" ; }`,
    'espocrm_install https://crm.ddev.site/ ; echo "install: $?"',
  ].join('\n');
  const r = bash(script, dir);
  assert.match(r.out, /^install: 0$/m);
  assert.doesNotMatch(r.out, /The\.Secret-9/, 'the password is never printed');
  const asked = fs.readFileSync(path.join(dir, 'asked.txt'), 'utf8').trim().split('\n');
  assert.deepStrictEqual(asked.map((a) => a.split(' ').pop()), ['step1', 'setupConfirmation', 'checkPermission', 'saveSettings', 'buildDatabase', 'createUser', 'savePreferences', 'finish'], 'EspoCRM\'s order');
  for (const a of asked) assert.match(a, /^php \/var\/www\/html\/workspace-espocrm\/espocrm-install\.php \/var\/www\/html\/espocrm \/var\/www\/html\/workspace-espocrm\/answers\.json [a-zA-Z0-9]+$/);
  assert.ok(!asked.join(' ').includes('Secret'), 'no password on a command line');
  assert.deepStrictEqual([...new Set(fs.readFileSync(path.join(dir, 'modes.txt'), 'utf8').trim().split('\n'))], ['600'], 'only its owner reads the answers');
  assert.ok(!fs.existsSync(path.join(dir, 'workspace-espocrm', 'answers.json')), 'the answers are removed once the last action ran');
  const answers = JSON.parse(fs.readFileSync(path.join(dir, 'answers-seen.json'), 'utf8'));
  assert.deepStrictEqual([answers.createUser['user-name'], answers.createUser['user-pass'], answers.saveSettings['site-url']], ['webmaster', 'The.Secret-9', 'https://crm.ddev.site']);
  // An action that stops: the answers go all the same.
  const stop = bash([
    'account_name=webmaster ; account_pass=x',
    `espocrm_exec() { case "$1" in *buildDatabase) echo 'Error: no database' ;; *) echo "ok \${1##* }" ;; esac ; }`,
    'espocrm_install https://crm.ddev.site ; echo "install: $?"',
  ].join('\n'), dir);
  assert.match(stop.out, /EspoCRM's installer stopped at buildDatabase\./);
  assert.match(stop.out, /^install: 1$/m);
  assert.ok(!fs.existsSync(path.join(dir, 'workspace-espocrm', 'answers.json')));
});

test('the installer script: EspoCRM\'s own installer actions, the answers read from a file, the password out of the session', () => {
  assert.match(INSTALL, /^if \(PHP_SAPI !== 'cli'\) \{ exit\(1\); \}$/m);
  assert.match(INSTALL, /require "\$root\/install\/entry\.php";/, 'EspoCRM\'s own installer');
  assert.match(INSTALL, /\$answers = json_decode\(\(string\) @file_get_contents\(\$file\), true\);/, 'the answers come from the file');
  assert.match(INSTALL, /if \(!preg_match\('\/\^\[a-zA-Z0-9\]\+\$\/', \$action\)\)/, 'only an action name');
  assert.match(INSTALL, /unset\(\$_SESSION\['install'\]\['user-pass'\]\);/, 'the password leaves the installer\'s session once the user is made');
  assert.match(INSTALL, /if \(\$action === 'finish'\) \{ \$_SESSION = \[\]; session_destroy\(\); \}/, 'the session goes after the last action');
  assert.doesNotMatch(INSTALL, /getopt\(/, 'nothing comes from the command line but the folder, the file and the action');
});

test('the build refuses what it cannot do, and the runtimes it is not proven on, before anything is changed', () => {
  assert.match(read('scripts/args/arg-espocrm.sh'), /choices=\['ddev', 'docker', 'podman', 'kubernetes'\]/);
  const build = fn('espocrm_build');
  const removed = build.indexOf('drop_database');
  assert.match(build, /case "\$\{runtime\}" in\n\s+ddev\|docker\|podman\|kubernetes\) ;;/);
  for (const what of ['case "${runtime}" in', 'declare -f rt_claim', 'espocrm_free_memory', '--add-users needs --install', '--sample-content needs --add-users']) {
    assert.ok(build.indexOf(what) > 0 && build.indexOf(what) < removed, `${what}: before anything is removed`);
  }
  assert.match(FUN, /^readonly ESPOCRM_MEMORY_MB=768;$/m);
  assert.match(FUN, /^readonly ESPOCRM_PHP='8\.3';$/m);
  assert.match(FUN, /^readonly ESPOCRM_DATABASE='mariadb:11\.4';$/m);
  assert.match(build, /ddev config --project-type=php --docroot=\$\{ESPOCRM_CODE\} --php-version=\$\{ESPOCRM_PHP\} --webserver-type=apache-fpm/, 'EspoCRM\'s folder is the document root: its own .htaccess sends a request on to public/');
  assert.ok(build.indexOf('base_url="$(espocrm_url)"') > build.indexOf('espocrm_write_config'), 'the address is read once the runtime has given the project its port');
  assert.match(fn('espocrm_write_config'), /\( cd "\$\{project_path\}" && rt_claim espocrm \) \|\| return 1 ;/, 'elsewhere the plugin claims the project');
});

test('the functions carry the names the core\'s tools look for, and the default accounts, teams and roles', () => {
  for (const name of ['set_espocrm_users', 'add_espocrm_users', 'cancel_espocrm_users', 'testing_configure_espocrm', 'espocrm_build', 'espocrm_cli_tool', 'espocrm_connect', 'espocrm_upgrade']) {
    assert.match(FUN, new RegExp(`^function ${name}\\(\\) \\{`, 'm'), `${name} is defined`);
  }
  assert.match(FUN, /users=\(owner developer sales viewer\);/);
  assert.match(fn('espocrm_site'), /espocrm_exec "php \/var\/www\/html\/\$\{ESPOCRM_FILES\}\/espocrm-site\.php \$1 \/var\/www\/html\/\$\{ESPOCRM_CODE\}"/, 'the site script in the web container, on EspoCRM\'s code');
  assert.match(fn('add_espocrm_users'), /php command\.php clear-cache/, 'EspoCRM keeps what a role allows in its cache');
  assert.doesNotMatch(FUN, /ddev stop -y/, 'ddev stop takes no -y');
  const r = bash('set_espocrm_users ; espocrm_json_accounts', folder());
  const accounts = JSON.parse(r.out.trim().split('\n').pop() as string);
  assert.deepStrictEqual(accounts.teams, ['Support', 'Sales']);
  assert.deepStrictEqual(Object.keys(accounts.roles), ['Case agent', 'Case viewer']);
  assert.strictEqual(accounts.roles['Case agent'].assignmentPermission, 'team', 'a case agent assigns within its team');
  assert.deepStrictEqual(accounts.roles['Case agent'].User, { read: 'team' }, 'and reads the users it may assign to');
  assert.strictEqual(accounts.roles['Case viewer'].Case.edit, 'no', 'a case viewer changes no case');
  assert.deepStrictEqual(accounts.users.map((a: any) => [a.userName, a.type, a.first, a.teams.join('+'), a.roles.join('+')]), [
    ['owner', 'admin', 'Owner', 'Support+Sales', ''], ['developer', 'regular', 'Developer', 'Support', 'Case agent'],
    ['sales', 'regular', 'Sales', 'Sales', 'Case agent'], ['viewer', 'regular', 'Viewer', 'Support', 'Case viewer']]);
  const sample = JSON.parse(bash('espocrm_json_sample', folder()).out.trim());
  assert.strictEqual(sample.cases.length, 5);
  assert.deepStrictEqual([...new Set(sample.cases.map((c: any) => c.teams[0]))], ['Support', 'Sales']);
});

test('--connect: EspoCRM makes the person\'s API user; its key and secret into the 0600 settings, never printed, the key file removed', () => {
  const dir = folder();
  fs.mkdirSync(path.join(dir, 'workspace-espocrm'));
  const settings = path.join(dir, 'plugin.espocrm.settings.yml');
  fs.writeFileSync(settings, read('config/plugin.espocrm.settings.yml'));
  const script = (answer: string) => [
    `WORKSPACE_CONFIG="${dir}" ; doc_name=dev ; PROJECT_NAME=crm`,
    'espocrm_url() { echo https://crm.ddev.site ; }',
    `espocrm_site() { input="$(cat)" ; echo "$input" > "${dir}/api-input.json" ; echo '{"apiKey":"KEY123","secretKey":"SECRET456"}' > workspace-espocrm/connect.json ; echo '${answer}' ; }`,
    'espocrm_connect developer ; echo "connect: $?"',
  ].join('\n');
  const refused = bash(script('Error: no user developer'), dir);
  assert.match(refused.out, /^connect: 1$/m);
  assert.match(refused.out, /EspoCRM does not know developer as an active user: nothing was changed/);
  assert.match(fs.readFileSync(settings, 'utf8'), /^secret_key: CHANGE_ME$/m, 'a refused person changes nothing');
  assert.ok(!fs.existsSync(path.join(dir, 'workspace-espocrm', 'connect.json')), 'the key file is removed');
  const ok = bash(script('{"ok":true,"user":"api-developer"}'), dir);
  assert.match(ok.out, /^connect: 0$/m);
  assert.doesNotMatch(ok.out, /KEY123|SECRET456/, 'the key and the secret are never printed');
  assert.deepStrictEqual(JSON.parse(fs.readFileSync(path.join(dir, 'api-input.json'), 'utf8')), { person: 'developer', file: '/var/www/html/workspace-espocrm/connect.json' });
  assert.ok(!fs.existsSync(path.join(dir, 'workspace-espocrm', 'connect.json')), 'the key file is removed once read');
  const text = fs.readFileSync(settings, 'utf8');
  assert.match(text, /^site: "dev\/crm"$/m);
  assert.match(text, /^url: https:\/\/crm\.ddev\.site$/m);
  assert.match(text, /^username: "developer"$/m);
  assert.match(text, /^api_key: "KEY123"$/m);
  assert.match(text, /^secret_key: "SECRET456"$/m);
  assert.match(text, /^default_scope: "Support"$/m);
  assert.strictEqual(fs.statSync(settings).mode & 0o777, 0o600);
});

test('the site script: EspoCRM\'s own application, its input on stdin, passwords by its hasher, the API user\'s secret to a 0600 file', () => {
  assert.match(SITE, /^if \(PHP_SAPI !== 'cli'\) \{ exit\(1\); \}$/m);
  assert.match(SITE, /^\$raw = stream_get_contents\(STDIN\);$/m, 'what it reads comes on its input');
  assert.match(SITE, /\$app = new Application\(\);\n\$app->setupSystemUser\(\);/, 'EspoCRM\'s own application');
  for (const verb of ['accounts', 'cancel', 'sample', 'counts', 'list', 'tidy', 'api-user']) assert.match(SITE, new RegExp(`'${verb}' => '`), `the site script answers ${verb}`);
  assert.match(php('accounts'), /\$hash->verify\(\$a\['password'\]/, 'a password is set only when it differs (setting it again ends the user\'s sessions)');
  assert.match(php('accounts'), /\$hash->hash\(\$a\['password'\]\)/, 'EspoCRM\'s hasher');
  assert.match(php('api_user'), /'type' => 'api', 'authMethod' => 'Hmac'/, 'an API user with HMAC');
  assert.match(php('api_user'), /'rolesIds' => \$person->getLinkMultipleIdList\('roles'\)/, 'with the person\'s roles');
  assert.match(php('api_user'), /'teamsIds' => \$person->getLinkMultipleIdList\('teams'\)/, 'and teams');
  assert.match(php('api_user'), /chmod\(\$file, 0600\);/, 'its key and secret only for their owner');
  assert.doesNotMatch(php('api_user'), /out\([^)]*secret/i, 'and never printed');
  assert.match(php('tidy'), /'name\*' => SITE_TEST_PREFIX \. '%'/, 'only the cases of a test run');
  assert.match(php('tidy'), /deleteFromDb/, 'removed for good');
  assert.match(php('sample'), /is there\./, 'once');
});

test('the assistant is told how to build, test and connect a site, and that the tracker works through EspoCRM\'s REST API', () => {
  const told = assistantContext();
  for (const c of COMMANDS) assert.ok(told.includes(c), `the assistant is told about ${c}`);
  for (const a of AGENTS) assert.ok(told.includes(a), `the assistant is told about ${a}`);
  assert.match(told, /768 MB of free memory/);
  assert.match(told, /--connect <user name>/);
  assert.match(told, /REST API/);
  assert.match(told, /HMAC/);
  assert.match(told, /Writes show the API user as their author/);
  assert.match(told, /may still post on their stream/);
});

test('the docs say container-based, name only what ships, say how the tracker signs in, and carry no personal value', () => {
  const docs = ['README.md', ...manifest.ai.agents, 'scripts/functions/fun-espocrm.sh', 'config/plugin.espocrm.settings.yml'];
  for (const f of docs) {
    const src = read(f);
    assert.doesNotMatch(src, /DDEV-only/i, `${f}: the workspace is container-based, DDEV by default`);
    assert.doesNotMatch(src, /\/home\/(?!YOUR_USER)[a-z]/, `${f} carries no personal path`);
    const mails = src.match(/[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+\.[a-z]{2,}/g) || [];
    for (const m of mails) assert.match(m, /@example\.(com|org)$/, `${f}: ${m} is not an example address`);
  }
  const readme = read('README.md');
  for (const c of COMMANDS) assert.ok(readme.includes(c), `the README lists ${c}`);
  const keys = [...read('config/plugin.espocrm.settings.yml').matchAll(/^([a-z_]+):/gm)].map((m) => m[1]);
  assert.ok(keys.length >= 15);
  for (const k of keys) assert.ok(readme.includes(`\`${k}\``), `the README describes the setting ${k}`);
  const flat = readme.replace(/\s+/g, ' ');
  assert.match(flat, /writes show the API user as their author/i, 'and why');
  assert.match(flat, /outside the workspace/, 'a site outside the workspace');
  assert.match(flat, /an API user the person makes there themselves/, 'only with an API user the person makes');
  assert.match(flat, /10\.1\.5/);
  assert.match(flat, /51e07fbe89d1/);
  assert.match(flat, /96fb77fa6014/);
  assert.match(flat, /AGPL-3\.0/, 'EspoCRM\'s licence, and that no code of it is carried');
  assert.match(flat, /takes its answers on the command line/, 'why the installer is fed from a file');
  assert.match(flat, /may still post on (its|their|a case's) stream/, 'the read-only role posts');
});
