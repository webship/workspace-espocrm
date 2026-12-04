#!/usr/bin/env bash

# workspace-name: EspoCRM (CRM)

# Installed by the EspoCRM plugin (plugins.sh --install espocrm); __WORKSPACE__ is the workspace it was installed into.
#
# Build an EspoCRM site in containers on the Workspace's php stack (Apache, PHP and MariaDB), from EspoCRM's release
# archive at the release this plugin pins (its sha256 checked): on DDEV at https://<name>.ddev.site. With --install
# EspoCRM's own installer runs, the workspace account the CRM's administrator; with --add-users the teams, the roles and
# the default users; with --sample-content their cases.

# Bootstrap.
# Find the workspace tooling from this script, so a fresh clone needs no setup.
WORKSPACE_SCRIPTS="${WORKSPACE_SCRIPTS:-$(cd "$(dirname "${BASH_SOURCE[0]}")/../core/scripts" && pwd)}";
source ${WORKSPACE_SCRIPTS}/bootstrap.sh || exit 1 ;

# Load workspace settings.
eval $(parse_yaml ${WORKSPACE_CONFIG}/workspace.__WORKSPACE__.settings.yml);

# Distribution.
distribution_name="espocrm";
distribution_title="EspoCRM";

ARGPARSE_DESCRIPTION="Build a ${distribution_title} site in __WORKSPACE__"
# The args file comes with the plugin: core/scripts/plugins/espocrm/ is where plugins.sh --install puts it.
source ${WORKSPACE_SCRIPTS}/plugins/espocrm/args/arg-espocrm.sh || exit 1 ;

shift $#;

espocrm_build ;
