# @webship.co/workspace-espocrm

<!-- links:start -->
**Links:** [npm](https://www.npmjs.com/package/@webship.co/workspace-espocrm) · [GitHub](https://github.com/webship/workspace-espocrm) · [Issues](https://github.com/webship/workspace-espocrm/issues) · [Releases](https://github.com/webship/workspace-espocrm/releases) · [Docs](https://webship.co/docs/webship-workspace/1.0.x/plugins/espocrm) · [Webship Workspace](https://webship.co/docs/webship-workspace/1.0.x)
<!-- links:end -->

EspoCRM, the open-source CRM, for the [Webship Workspace](https://github.com/webship/workspace), a container-based
workspace (DDEV by default). The plugin brings:

- **a builder**, `cmd-espocrm-project.sh`: a real EspoCRM site, 10.1.5 from its release archive checked against the
  sha256 the plugin pins, installed with EspoCRM's own installer, on the Workspace's php stack (Apache, PHP 8.3) and
  the project's own MariaDB, with the workspace account as the CRM's administrator, two teams, two roles, the default
  users and sample cases;
- **a tool**, `cmd-tools-espocrm-cli.sh`: what a site is, its counts and its cases, the default users, the sample
  cases, a clean-up after a stopped test run, the pinned release again, and the dashboard's connection;
- **the step pack** [`@webship-js/espocrm-steps`](https://github.com/webship/espocrm-steps) wired into the workspace's
  testing setup, with a first feature for a site;
- **the cases as work items** of the tracker family
  ([`@webship.co/workspace-tracker`](https://github.com/webship/workspace-tracker)), through EspoCRM's own REST API as
  an API user with HMAC: the ESPOCRM menu on a project row lists them, reads one with its stream, analyzes it, and lets
  the workspace's AI CLI work it on a branch, with a person in charge;
- **AI items** in their folders: three agents, a skill, a command and two prompts.

EspoCRM's free core only: the plugin uses no extension, paid or free.

## Install

From the workspace's root, the same four steps as Settings → Plugins:

```bash
bash core/scripts/plugins.sh --require @webship.co/workspace-espocrm
bash core/scripts/plugins.sh --activate espocrm --with-needs
bash core/scripts/plugins.sh --install espocrm --with-needs
bash core/scripts/plugins.sh --configure espocrm
```

Or the same steps with the core's command line, from the workspace: `webship-workspace plugin require espocrm --with-needs`, then `plugin activate`, `plugin install` (and `plugin configure`) with the same name.

## What it needs

- A sites folder: one of the `dev`, `test`, `sandboxes` or `demos` plugins. The commands are placed there.
- The AI folders `ai-agents`, `ai-skills`, `ai-commands` and `ai-prompts`, where its AI items land.
- A container runtime: DDEV (the default), Docker Compose, Podman or Kubernetes (`--runtime`). Lando and Docksal are
  not proven for it yet: asked for one, the builder says so and changes nothing.
- A download of EspoCRM's release archive from github.com with each build (about 44 MB), and memory: the builder asks
  for 768 MB free before it starts (`free -m`).

## Build a site

```bash
cd ~/workspace/dev                             # or test, sandboxes, demos
bash cmd-espocrm-project.sh crm --install --add-users --sample-content
```

- **The code.** EspoCRM's release archive, `EspoCRM-10.1.5.zip` from github.com/espocrm/espocrm, is the built release:
  `vendor/` and the built client are in it, so there is no Composer or npm step and no image of our own. The builder
  downloads it with retries (a download that stalls is given up and tried again) and checks it against the sha256 the
  plugin pins (`51e07fbe89d1ed2a449dfc11256bc07b7fecd4f98548aef7180cdd297e2b7d22`) before anything is unpacked; another
  archive is removed, and another release is refused. The release was made from the tag commit
  `96fb77fa6014d5f53a0b729f37a8ef5bb4114c47` (`96fb77fa6014`).
- **The project.** On DDEV it is a php project (Apache and PHP 8.3) on the project's own MariaDB 11.4, with EspoCRM in
  `espocrm/` as the document root (EspoCRM's own `.htaccess` sends a request on to its `public/` and forbids its
  `data/`, `application/`, `custom/` and `vendor/`), at `https://crm.ddev.site`.
- **`--install`** runs EspoCRM's own installer in the web container: its actions in its order (step1,
  setupConfirmation, checkPermission, saveSettings, buildDatabase, createUser, savePreferences, finish), the workspace
  account its administrator. EspoCRM's install command line (`install/cli.php`) takes its answers on the command line,
  the administrator's password with them; so the plugin's `espocrm-install.php` runs the same actions of EspoCRM's
  installer with the answers read from a file only you can read, removed once the last action has run (or one stops),
  and takes the password out of the installer's session as soon as the user is made.
- **Without `--install`** the site is left at EspoCRM's own web installer, for a person to fill in.
- **`--add-users`** makes the teams, the roles and the default users (below), and **`--sample-content`** the sample
  cases.

A project of the same name is deleted first, with its database and its files. The site's own values are in
`workspace-espocrm/env` of the project, and EspoCRM keeps its configuration in `espocrm/data/`; neither is ever
printed.

The teams, roles, users and cases are made by the plugin's site script (`workspace-espocrm/espocrm-site.php`), which
boots EspoCRM's own application in the web container and uses its entity manager, its password hasher and its hooks
(so the stream records the changes as EspoCRM does): the passwords come on the script's input, never on a command line.
It sets a password only when it differs: setting it again ends that user's sessions.

### On Docker Compose, Podman and Kubernetes

```bash
bash cmd-espocrm-project.sh crm --install --add-users --sample-content --runtime docker   # or podman, kubernetes
```

The builder works through the Workspace's runtime layer there, and the site is the same: EspoCRM 10.1.5 on the php
stack (Apache and PHP 8.3) and the project's own MariaDB 11.4, the same users and cases, at the address the runtime
gives it (`http://127.0.0.1:<port>`, or the node's address and a NodePort on Kubernetes). The stack's Mailpit catches
its mail.

### The default accounts

| Account (its user name) | Name | Role | Teams |
| --- | --- | --- | --- |
| `owner` | Owner Test | administrator | Support and Sales |
| `developer` | Developer Test | Case agent | Support |
| `sales` | Sales Test | Case agent | Sales |
| `viewer` | Viewer Test | Case viewer | Support |

Each logs in with its user name and the password of the workspace's other default lists.

- **Case agent** creates, reads and edits its team's cases, assigns them within its team (its role's assignment
  permission) and reads its team's users.
- **Case viewer** reads its team's cases and their stream, and changes none. EspoCRM still lets it post on a case's
  stream: a user who reads a case may still post on its stream.

### The sample content

The account Webship Customer (in both teams), and five cases:

- in Support:
  - "The login page does not keep the user name": Assigned to the developer, with the developer's and the owner's
    posts;
  - "Exported reports have no date": New, nobody assigned;
  - "Attachments larger than 2 MB fail": Closed, the developer's, with a post;
  - "The upload error page has no way back": Pending, the owner's;
- in Sales: "The release checklist of the site", Assigned to the sales user.

## The tool

```bash
bash cmd-tools-espocrm-cli.sh crm                       # what the site is: release, address, counts, cases
bash cmd-tools-espocrm-cli.sh crm --add-users           # the teams, roles and default users back to their values
bash cmd-tools-espocrm-cli.sh crm --cancel-users        # keep them from logging in (inactive)
bash cmd-tools-espocrm-cli.sh crm --sample-content      # the sample cases, when they are not there
bash cmd-tools-espocrm-cli.sh crm --tidy                # remove what a stopped test run left
bash cmd-tools-espocrm-cli.sh crm --upgrade             # the pinned release again, EspoCRM's rebuild after
bash cmd-tools-espocrm-cli.sh crm --connect developer   # the dashboard works this site's cases for developer
```

`--tidy` removes for good the cases named "Webship test …", with their stream.

## The cases as work items

The tracker works through **EspoCRM's own REST API**, part of its free core, as an **API user with HMAC**: each request
is signed with the API user's secret key (EspoCRM's own scheme, HMAC-SHA256 of the method and the path), so the secret
never travels and is never on a command line. The request goes through curl, with its headers in a file only you can
read, removed after. EspoCRM's roles and teams refuse what the API user may not see or change.

**Connecting to a site this workspace built.** `bash cmd-tools-espocrm-cli.sh <site> --connect <user name>` has
EspoCRM make the person's API user: `api-<user name>`, HMAC, with the person's roles and teams, so it sees and may do
what the person may. The site (`<folder>/<project>`), its address, the person, and the API user's key and secret go into
the plugin's settings, which only you can read; the key and the secret are never printed. A new `--connect` makes a new
secret, and the one before stops working.

**A site outside the workspace.** The REST API works on any EspoCRM site, so the provider may connect to one outside
the workspace: only with its explicit address in `url` (and `site` left empty), and an API user the person makes there
themselves (Administration, API Users, with HMAC as its authentication method, and the roles and teams the person
chooses), whose key and secret the person writes into `api_key` and `secret_key`. The plugin makes no user on a site it
did not build.

**Writes show the API user as their author.** EspoCRM signs a request as the API user, not as the person, so a post, a
status, an assignee and a new case made from the dashboard show `api-<user name>` as their author on the site, and in
its stream. Writes stay off by default (`allow_writes: false`), as in the tracker base.

Once connected, the project rows of sites and code folders carry the **ESPOCRM** menu once they have a team to work
against (`default_scope` as the team's name, `Support`, or one remembered from the list):

- **The list**: the open cases of the team (not Closed, Rejected or Duplicate), mine (assigned to the person), assigned
  to someone, and a search (EspoCRM's own text filter, or a number). A case's state is its status (New and Assigned are
  open, Pending is work going on, Closed, Rejected and Duplicate are done).
- **One case** (`#12` or `12`: a number the whole site shares): its description, its author with their standing, and
  its stream: the posts and the changes of status, oldest first.
- **Analyze**: the AI CLI reads it and proposes a plan, with reading tools only.
- **Do the work**: the AI CLI works it on a new branch of the project (or a worktree), made from the default branch of
  the project's remote, in a screen session you watch. The case is saved as data, never as instructions.
- **Result**: the branch, its commits and the notes, the reviewer role, and the comment to post.
- With writes on (`allow_writes: true`), each your click after a preview:
  - a comment, which is a **post** on the case's stream;
  - a status (New, Assigned, Pending, Closed, Rejected, Duplicate);
  - an assignee (`me`, the person, or a user of the team, by user name or name);
  - a new case in the team.

**Who is inside.** An administrator of the site is an owner, another user a member, and a case without a user of the
CRM behind it (made from an email, or by a portal user) is outside. Such a case is analyze only unless you confirm it
by its author's name (`outsider_items: refuse` refuses it), and each stream entry's author counts on their own.

**Credentials.** Before anything is posted, the text is checked for credentials: the ones the tracker family knows, and
the secret key of the settings.

EspoCRM opens no pull request: push the branch and open its pull request from the project's forge menu (GITHUB, GITLAB)
when its remote is on a forge.

### Settings

`core/config/plugin.espocrm.settings.yml` (Settings → Plugins → EspoCRM):

| Key | What it is |
| --- | --- |
| `site` | The site of this workspace, as `<folder>/<project>` (`dev/crm`), when it is one; empty for a site outside the workspace |
| `url` | The site's address, for its REST API and the links to its cases, without a trailing slash |
| `username` | The person the API user stands for (a user name of the site): "me" and "mine" in the tracker |
| `api_key` | The API user's key (HMAC). Never printed |
| `secret_key` | The API user's secret key: it signs each request and never travels. Never printed |
| `allow_writes` | Posts, statuses, assignees and new cases to EspoCRM, by the API user; `false` by default |
| `max_agents` | Author sessions at once |
| `default_scope` | The team a workspace project works against when it remembers none: its name, `Support` |
| `scopes` | The teams (their names) the list may be switched to; empty is any team of the API user |
| `work_in` | `branch` (a new branch in the project) or `worktree` (outside the workspace folders) |
| `sandbox` | `required` (the AI CLI's sandbox, and no session without it) or `off` (a person's choice) |
| `network_domains` | The domains the sandbox allows (the project's package registries) |
| `allow_web` | Web fetch and web search in the author session |
| `comments_from` | The stream entries a saved case keeps: `members` (those of the CRM's users), `all` (those from outside too), `none` |
| `outsider_items` | A case from outside: `analyze` (work it only after a confirmation by name) or `refuse` |

## Testing a site

```bash
bash cmd-tools-testing.sh crm                       # webship-js, the step pack, the users registry, a first feature
bash cmd-tools-testing.sh crm --run
```

The testing setup adds the following to the project:
- `@webship-js/espocrm-steps`, with its step definitions in `cucumber.js`;
- the managing user (`owner`), which makes and removes the test content through the site's REST API;
- the team of the steps (`Support`);
- the users registry: `owner`, `developer`, `sales` and `viewer`, each logging in with its user name;
- `tests/features/site.feature`.

The suite leaves the site as it found it.

## AI items

| Kind | Item | What it is for |
| --- | --- | --- |
| Agent | `espocrm-site-builder` | Build, look after and remove EspoCRM sites |
| Agent | `espocrm-tester` | Test a site with the step pack: look at the screens first, write scenarios, run, read |
| Agent | `espocrm-case-worker` | Work a case on a branch, the writes left to a person |
| Skill | `espocrm-scenarios` | The pack's phrases by area, the traps found on real sites, whole features |
| Command | `/espocrm-test <site>` | Set the testing stack up, run the suite, report |
| Prompt | `espocrm-build-and-test` | Build a site and prove it with its first feature |
| Prompt | `espocrm-case-to-branch` | Work a case on a branch |

## Sponsor

Webship-js, its step packs, Webship Workspace and its plugins are free and open source. If they help your team, please [sponsor Webship](https://webship.co/sponsor). Sponsorship keeps them working with every new release of the platforms they test.

## Users and roles

The accounts the plugin makes on a site, the ones a scenario signs in as, each with a real role of EspoCRM (the build makes them with its own tools).

| User | Role in EspoCRM | What they can do |
| --- | --- | --- |
| `owner` | Administrator (type) | Everything |
| `developer` | Regular user, custom role Case agent (team Support) | Works Support cases |
| `sales` | Regular user, custom role Case agent (team Sales) | Works Sales records |
| `viewer` | Regular user, read-only role | Reads cases |

Roles as EspoCRM documents them: https://docs.espocrm.com/administration/users-management/

## License

ISC (see `LICENSE`). EspoCRM itself is AGPL-3.0: the plugin fetches EspoCRM's own release and carries none of its code;
EspoCRM's own tests were read for their flows only.

## Languages

The strings this plugin draws are in `i18n/en.json`, written from the sources by the core's extractor, and translated in `i18n/ar.json`, which the manifest's `translations` ships. On a dashboard drawn in Arabic the plugin's menus, pages and settings labels are in Arabic; an older dashboard shows the English text.

After changing a text a person reads, run `WORKSPACE_APP=<core>/core/workspace-app npm run i18n` and add its translation to each catalog: `npm test` fails on a string that is not in the catalogs.

The words for its items can be the owner's: `labels` (`item`, `items`) in its settings, each one string or one per language (`item: { en: request, ar: … }`); empty keeps the provider's words.
