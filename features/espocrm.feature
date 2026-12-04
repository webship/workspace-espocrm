Feature: The EspoCRM plugin on the dashboard
  Once the plugin is activated and installed, the sites folders offer the EspoCRM builder, each AI folder lists the
  items of its kind the plugin ships, the Plugins page lists the plugin with its settings, and the project rows of
  sites and code folders carry the ESPOCRM menu of cases once a site is connected.

  # Settings lists every plugin that was added; the package and what the plugin ships are on its own page.
  Scenario: Settings lists the plugin, and its own page names its package, what it ships and its settings
    Given I am on "/settings"
     Then I should see "EspoCRM"
     When I go to "/settings/plugin/espocrm"
     Then I should see "@webship.co/workspace-espocrm"
      And I should see "cmd-espocrm-project.sh"
      And I should see "espocrm-site-builder"
      And I should see "Writes to EspoCRM (cases)"

  Scenario: A sites folder offers the EspoCRM builder
    Given I am on "/dev"
     Then "option[value='cmd-espocrm-project.sh']" should be attached

  # The AI folders are searched by name: with every plugin on, a folder lists more than one page of items.
  Scenario: The AI Agents folder lists the agents the plugin ships
    Given I am on "/ai-agents?q=espocrm-"
     Then I should see "espocrm-site-builder"
      And I should see "espocrm-tester"
      And I should see "espocrm-case-worker"

  Scenario: The AI Skills folder lists the skill the plugin ships
    Given I am on "/ai-skills?q=espocrm-scenarios"
     Then I should see "espocrm-scenarios"

  Scenario: The AI Commands folder lists the command the plugin ships
    Given I am on "/ai-commands?q=espocrm-test"
     Then I should see "espocrm-test"

  Scenario: The AI Prompts folder lists the prompts the plugin ships
    Given I am on "/ai-prompts?q=espocrm-"
     Then I should see "espocrm-build-and-test"
      And I should see "espocrm-case-to-branch"

  # The cases as work items (@webship.co/workspace-tracker), through the site's REST API as an API user with HMAC. The
  # list asks the site again when its View changes. It needs a connected site (its API user's secret) and a project in
  # the dev folder: CI has none, so it skips this, saying why.
  @needs-setting-espocrm-secret_key @needs-setting-espocrm-default_scope @needs-project-dev
  Scenario: The case list follows its View
    Given I am on "/dev"
     When I click on the element ".act-menu-espocrm > button"
      And I click on the element ".act-menu-espocrm a[hx-get*='/tracker/list/']"
     Then eventually I should see "All open cases ·" within 60 seconds
     When I select "My cases" from "view"
     Then eventually I should see "My cases ·" within 60 seconds
