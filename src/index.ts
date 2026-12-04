/**
 * EspoCRM for Webship Workspace: a platform plugin and a provider of the tracker family.
 *
 * What the package carries is placed by the installer from the manifest: the builder and the tool in the sites
 * folders, their functions and argparse under core/scripts/plugins/espocrm/ (with the PHP scripts the builder runs in
 * the web container: EspoCRM's own installer fed from a file, and the site script with EspoCRM's own application; and
 * the first feature of a site), and its AI items (ai/ in this package) in the folder of their kind.
 *
 * What register() adds: the cases of an EspoCRM site as work items (@webship.co/workspace-tracker), through EspoCRM's
 * own REST API as an API user with HMAC: the ESPOCRM menu on the project rows, the list of a team, one case with its
 * stream, analyze, do the work with the workspace's AI CLI on a branch, and, with writes on, a post, a status, an
 * assignee and a new case, each a person's click after a preview. And what the assistant is told.
 *
 * Everything the dashboard is asked for goes through `api`; this package requires nothing from the dashboard's own
 * files, so it can be installed from npm and removed without a trace.
 */

import type { PluginApi } from '@webship.co/workspace-plugin-api';
import { registerTracker } from '@webship.co/workspace-tracker';

import { espocrmTracker } from './lib/tracker';

export { espocrmTracker };

/** The plugin's name: a site is a php project in containers that the plugin claims, and the core's tools call its functions under it. */
export const PLATFORM = 'espocrm';

/** The commands the installer places in every sites folder. */
export const COMMANDS = ['cmd-espocrm-project.sh', 'cmd-tools-espocrm-cli.sh'];

/** The agents the installer places in the AI Agents folder. */
export const AGENTS = ['espocrm-site-builder', 'espocrm-tester', 'espocrm-case-worker'];

/** The skill the installer places in the AI Skills folder (a folder each, with its SKILL.md). */
export const SKILLS = ['espocrm-scenarios'];

/** The slash command the installer places in the AI Commands folder. */
export const AI_COMMANDS = ['espocrm-test'];

/** The prompts the installer places in the AI Prompts folder: each a whole launch command for a new session. */
export const PROMPTS = ['espocrm-build-and-test', 'espocrm-case-to-branch'];

/** What the assistant is told about EspoCRM sites in this workspace (the cases are told by the tracker). */
export function assistantContext(): string {
  return [
    'EspoCRM (a plugin, @webship.co/workspace-espocrm), the open-source CRM: a site is built with',
    '`bash cmd-espocrm-project.sh <name> --install --add-users --sample-content` from a sites folder (dev, test, sandboxes, demos):',
    'EspoCRM 10.1.5, the release the plugin pins (its release archive from github.com/espocrm/espocrm, checked against its sha256 before it is unpacked), on the Workspace\'s php stack (Apache, PHP 8.3, MariaDB 11.4),',
    'on DDEV at https://<name>.ddev.site, or with `--runtime docker`, `podman` or `kubernetes` at the address the runtime gives it.',
    'It is installed with EspoCRM\'s own installer: its actions in its order, their answers from a file only the owner reads, removed after (EspoCRM\'s install command line would take the password on the command line). The builder asks for 768 MB of free memory before it starts.',
    '`--install` makes the workspace account the CRM\'s administrator; without it the site is left at EspoCRM\'s own web installer.',
    '`--add-users` adds the teams Support and Sales, the roles Case agent and Case viewer, and the default users, logging in with their user names: owner (administrator, both teams), developer (a case agent of Support), sales (a case agent of Sales only) and viewer (reads Support\'s cases, changes none, may still post on their stream);',
    '`--sample-content` adds an account and cases in both teams, with an assignee, posts and EspoCRM\'s statuses (New, Assigned, Pending, Closed).',
    '`bash cmd-tools-espocrm-cli.sh <name>` says what the site is, its counts and its cases;',
    '`--sample-content` adds the sample cases later, `--tidy` removes for good the cases a stopped test run left ("Webship test …"), `--add-users` gives the default users back their values and `--cancel-users` keeps them from logging in, `--upgrade` brings the site to the pinned release,',
    'and `--connect <user name>` points the dashboard\'s EspoCRM at the site for that person: EspoCRM makes the person\'s API user (HMAC, the person\'s roles and teams), its key and secret in the plugin\'s settings, never shown.',
    'The dashboard\'s EspoCRM tracker works through EspoCRM\'s own REST API, each request signed with the API user\'s secret; a site outside the workspace works too, with its address and an API user the person made there. Writes show the API user as their author; its comment is a post on the case\'s stream.',
    'A user sees the cases of the teams it is in, and EspoCRM answers a case of another team with "403 You don\'t have access to this area.".',
    '`bash cmd-tools-testing.sh <name>` sets up webship-js with the EspoCRM step pack; `--run` runs the suite.',
    `For EspoCRM sites hand over to the agent \`${AGENTS[0]}\`, for testing one to \`${AGENTS[1]}\`, for working a case to \`${AGENTS[2]}\`.`,
    `The plugin also places the skill ${SKILLS.map((a) => `\`${a}\``).join(', ')} (the step pack's phrases, by area) in ai-skills/,`,
    `the command ${AI_COMMANDS.map((a) => `\`/${a} <site>\``).join(', ')} in ai-commands/ and the prompts ${PROMPTS.map((a) => `\`${a}\``).join(' and ')} in ai-prompts/.`,
    'Never run EspoCRM\'s tools on the host for a project; removing the project removes its database and its files too.',
  ].join(' ');
}

export function register(api: PluginApi): void {
  registerTracker(api, espocrmTracker(api));
  if (typeof api.addAssistantContext === 'function') api.addAssistantContext(assistantContext);
}
