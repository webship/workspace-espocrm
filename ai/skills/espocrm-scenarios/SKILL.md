---
name: espocrm-scenarios
description: Write webship-js scenarios for an EspoCRM site (the open-source CRM) of the Webship Workspace from phrases that exist — the EspoCRM step pack's steps by area (logging in and out and a refused login, test content, a new case, one case with its posts, status, assignee and teams, the case list with its filters and search, and what a user outside a team or role may not see or do), the sample cases they read, and the traps found on real sites. Use when writing or fixing an EspoCRM scenario.
---

# espocrm-scenarios

Scenarios for a site built with the EspoCRM plugin (`bash cmd-espocrm-project.sh <site> --install --add-users
--sample-content`) in a container-based workspace (DDEV by default), tested with webship-js and
`@webship-js/espocrm-steps` once `bash cmd-tools-testing.sh <site>` set the project up. Every phrase below exists in
the pack or in webship-js; a scenario names no platform.

## Accounts

- `Given I am a logged in user with the "developer" user`: `owner` (an administrator, both teams), `developer` (a case
  agent of Support), `sales` (a case agent of Sales only), `viewer` (reads Support's cases, changes none). `Given I am
  not logged in` is a visitor.
- The site logs in with the user name (`developer`), and shows the user's full name ("Developer Test") in its menu.
- The accounts, teams and roles are made by the build (`cmd-tools-espocrm-cli.sh <site> --add-users`); a suite never
  creates or removes one, and never writes a password: it logs in by the handle.

## Phrases by area

| Area | Steps |
| --- | --- |
| Session | `I am a logged in user with the "developer" user`, `I log in with the "developer" user`, `I log in as "…" with the password "…"`, `the login should be refused with "Wrong username/password"`, `I am not logged in`, `I log out`, `I should be logged in as "Developer Test"` (or the handle), `I should not be logged in` |
| Test content | `there is a case "Webship test …"` (`in the team "Sales"`; it goes after the scenario), `there is no case "Webship test …"` |
| New case | `I create a case "Webship test …"` (`with the description "…"`; it goes after the scenario) |
| One case | `I open the case "…"`, `I post "…" on the case`, `I set the status of the case to "Pending"`, `I assign the case to "Owner Test"` (or `"nobody"`), `I set the teams of the case to "Sales"`, `the status of the case should be "…"`, `the case should be assigned to "…"` (`should not be assigned`), `the case should be in the team "…"` (`should not be`), `the case should show the post "…" by "…"`, `the case should show the status change to "…" by "…"` |
| Lists | `I open the open cases` (`all the cases`, `the closed cases`), `I search the cases for "…"`, `the case list should show "…"` (`should not show`), `the case list should be empty` |
| May not | `I should be refused the case "…"`, `I should not be able to change the case` |

## The sample content

`--sample-content` adds the account Webship Customer and, in Support: "The login page does not keep the user name"
(Assigned to the developer, with the developer's post "Reproduced on the test site." and the owner's post "The session
cookie is set too late."), "Exported reports have no date" (New, nobody assigned), "Attachments larger than 2 MB fail"
(Closed), "The upload error page has no way back" (Pending, the owner's); in Sales "The release checklist of the site"
(Assigned to the sales user). A suite reads them and never changes them.

## Traps found on real sites

- The case list remembers its filter and its search in the browser, for the next user too: the list steps choose them
  every time.
- A case agent assigns within its team (its role's assignment permission), so a new case is not assigned to its maker.
- A field's pencil shows only while the pointer is on it, and the site saves without a page load: the steps wait for
  the record and the stream.
- A case of a team the user is not in answers "403 You don't have access to this area."; the refusal step lets through
  exactly the lines the site logs for it, and the scenario keeps the fail mode.
- The read-only role may still post on a case's stream.

## Whole features

`examples/` holds three features that pass on a site built with `--install --add-users --sample-content`: the session
(`session.feature`), a case worked by a user (`case.feature`) and what each user may see and do (`permissions.feature`).

## The book

For any automated functional testing in this work (a Gherkin feature, a step definition, choosing a
step, a test run and its failures), read the book *Automated Functional Testing Recipes* first.

- **Where.** Use the first that exists: `.claude/automated-functional-testing-recipes/` in the project,
  `~/.claude/automated-functional-testing-recipes/` (installed by webship/webship-js-ai-agent,
  webship/webship-js-skills or webship/ai-agents), or
  https://github.com/webship/webship-js-ai-agent/tree/2.0.x/automated-functional-testing-recipes
- **How.** Its `README.md` first, then the chapter that matches the task (one file per chapter,
  named by its subject), not the single complete file.
- **Which wins.** The installed webship-js package and the step pack are the source of truth for
  step phrasing. When they differ from the book, follow them and say so.
- **For a site.** Start with `ch10-authentication-authorization.md` (logins, refusals and what each role may do),
  `ch07-waiting-dynamic-content.md` (waiting on the app's own signals) and `ch26-testing-cms-applications.md`
  (content made and removed, roles, a workflow across roles).
