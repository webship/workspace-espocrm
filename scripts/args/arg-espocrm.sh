#!/usr/bin/env bash

argparse "$@" <<ARGEOF || exit 1
parser.add_argument('PROJECT_NAME',
                    help='The name of the project: its folder, its project in containers and its host name.')
parser.add_argument('--runtime',
                    dest='RUNTIME',
                    default="_none_",
                    choices=['ddev', 'docker', 'podman', 'kubernetes'],
                    help='The container runtime to build on: ddev (the default), docker (Docker Compose), podman or kubernetes. EspoCRM is not proven on Lando or Docksal yet.')
parser.add_argument('-i', '--install',
                    action='store_true',
                    default=False,
                    help='Install EspoCRM with its own installer (its actions in its order, the answers from a file only you can read, removed after), the workspace account the CRM\'s administrator. Without it the site is left at EspoCRM\'s own web installer.')
parser.add_argument('-a', '--add-users',
                    action='store_true',
                    default=False,
                    help='With --install, add the teams Support and Sales, the roles Case agent and Case viewer, and the default users the test scenarios log in as: owner (administrator), developer (Support), sales (Sales) and viewer (reads Support\'s cases).')
parser.add_argument('-s', '--sample-content',
                    action='store_true',
                    default=False,
                    help='With --install and --add-users, add the sample cases the step pack and the tracker are tested on: an account and cases in both teams, with an assignee, posts and EspoCRM\'s statuses.')
parser.add_argument('-v', '--release',
                    dest='ESPOCRM_VERSION',
                    default="",
                    help='The release of EspoCRM: only 10.1.5, the release this plugin pins (its archive\'s sha256 checked), is built. Example: --release 10.1.5')
parser.add_argument('-l', '--launch',
                    action='store_true',
                    default=False,
                    help='Open the site in a browser when it is ready.')
ARGEOF
