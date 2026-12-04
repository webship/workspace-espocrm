#!/usr/bin/env bash

argparse "$@" <<ARGEOF || exit 1
parser.add_argument('PROJECT_NAME',
                    help='The name of the EspoCRM project in this folder.')
parser.add_argument('-a', '--add-users',
                    action='store_true',
                    default=False,
                    help='Make the teams, the roles and the default users (owner, developer, sales, viewer), or give them back their names, passwords, teams and roles.')
parser.add_argument('-c', '--cancel-users',
                    action='store_true',
                    default=False,
                    help='Keep the default users from logging in (inactive): their work stays.')
parser.add_argument('-s', '--sample-content',
                    action='store_true',
                    default=False,
                    help='Add the sample cases the step pack and the tracker are tested on; a case of the same name already there is left alone.')
parser.add_argument('-t', '--tidy',
                    action='store_true',
                    default=False,
                    help='Remove for good what a test run that was stopped half way left: its cases, named "Webship test …", with their stream.')
parser.add_argument('-u', '--upgrade',
                    action='store_true',
                    default=False,
                    help='Bring the site to the release this plugin pins: EspoCRM\'s release archive unpacked again (its data/ and custom/ stay), then its own rebuild and clear-cache.')
parser.add_argument('--connect',
                    dest='CONNECT',
                    default="_none_",
                    help='Point the dashboard\'s EspoCRM at this site for this person (a user name): EspoCRM makes the person\'s API user (HMAC, the person\'s roles and teams), whose key and secret go into core/config/plugin.espocrm.settings.yml (never shown).')
ARGEOF
