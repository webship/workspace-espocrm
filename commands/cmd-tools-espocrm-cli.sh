#!/usr/bin/env bash

# Installed by the EspoCRM plugin (plugins.sh --install espocrm); __WORKSPACE__ is the workspace it was installed into.
#
# An EspoCRM site of this folder: what it is, its counts and its cases; --add-users and --cancel-users the default
# users; --sample-content the sample cases; --tidy what a stopped test run left; --upgrade the pinned release;
# --connect the dashboard's EspoCRM to this site (an API user with HMAC for a person of it).

# Bootstrap.
# Find the workspace tooling from this script, so a fresh clone needs no setup.
WORKSPACE_SCRIPTS="${WORKSPACE_SCRIPTS:-$(cd "$(dirname "${BASH_SOURCE[0]}")/../core/scripts" && pwd)}";
source ${WORKSPACE_SCRIPTS}/bootstrap.sh || exit 1 ;

# Load workspace settings.
eval $(parse_yaml ${WORKSPACE_CONFIG}/workspace.__WORKSPACE__.settings.yml);

ARGPARSE_DESCRIPTION="An EspoCRM site of __WORKSPACE__: what it is, its users, its sample cases"
# The args file comes with the plugin: core/scripts/plugins/espocrm/ is where plugins.sh --install puts it.
source ${WORKSPACE_SCRIPTS}/plugins/espocrm/args/arg-espocrm-cli.sh || exit 1 ;

shift $#;

espocrm_cli_tool ;
