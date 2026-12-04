#!/usr/bin/env bash

# EspoCRM for the Webship Workspace: build a site of EspoCRM (the open-source CRM) on the Workspace's php stack from
# EspoCRM's release archive at the release this plugin pins, install it with EspoCRM's own installer, make its teams,
# roles, default users and sample cases, and wire its step pack into the testing setup.
#
# Placed by `plugins.sh --install espocrm` in core/scripts/plugins/espocrm/functions/, where bootstrap sources it after
# the core's own functions. Everything runs in containers, never on the host:
#   - DDEV (the default): a php project (Apache, PHP 8.3, MariaDB 11.4) with EspoCRM in espocrm/ (the document root:
#     EspoCRM's own .htaccess sends a request on to its public/ and forbids its data/, application/, custom/ and
#     vendor/), at https://<name>.ddev.site; DDEV's mail catcher takes the site's mail.
#   - Docker Compose, Podman and Kubernetes (--runtime docker|podman|kubernetes), through the core's runtime layer: the
#     same php stack, at the address the runtime gives it; the stack's Mailpit takes the site's mail.
# Lando and Docksal are not proven yet: asked for one, the builder says so and changes nothing.
# EspoCRM's code comes from its release archive on github.com/espocrm/espocrm (EspoCRM-<release>.zip, the built
# release: vendor/ and the built client in it, so there is no Composer or npm step), checked against the sha256 this
# plugin pins before anything is unpacked. The release was made from the tag commit this plugin names.
# EspoCRM's install command line takes its answers on the command line, the administrator's password with them; so the
# plugin's espocrm-install.php runs EspoCRM's own installer actions in its order with the answers read from a file only
# its owner can read, removed once the last action has run.
# The site's teams, roles, users and sample cases go through EspoCRM's own application in the web container
# (espocrm-site.php): what it reads (users, passwords) comes on its input, never on a command line.
#
# The dashboard's tracker works the cases of an EspoCRM site through EspoCRM's own REST API (part of its free core), as
# an API user with HMAC: --connect makes one for a person of a site this workspace built, with the person's roles and
# teams, and its key and secret go into the plugin's settings, which only you can read.
#
# The container tool has no project type for EspoCRM, so a site of this plugin is recognised by a file on DDEV
# (.ddev/config.espocrm.yaml, written by the builder), and by the plugin's claim elsewhere.
# Four names are the ones the core's tools look for:
#   set_espocrm_users          the default accounts                     (cmd-tools-add-users.sh <project> espocrm)
#   add_espocrm_users          make them, with their teams and roles    (the same tool, and --add-users of the builder)
#   cancel_espocrm_users       keep them from logging in                (cmd-tools-cancel-users.sh <project> espocrm)
#   testing_configure_espocrm  the step pack in the testing stack       (cmd-tools-testing.sh <project>)

# The step pack a site is tested with, and the release line it is required at.
readonly ESPOCRM_STEPS_PACKAGE='@webship-js/espocrm-steps';
readonly ESPOCRM_STEPS_VERSION='^2.0.0';

# The release this plugin pins: its archive, the archive's sha256, and the tag commit the release was made from.
readonly ESPOCRM_RELEASE='10.1.5';
readonly ESPOCRM_SHA256='51e07fbe89d1ed2a449dfc11256bc07b7fecd4f98548aef7180cdd297e2b7d22';
readonly ESPOCRM_COMMIT='96fb77fa6014d5f53a0b729f37a8ef5bb4114c47';
readonly ESPOCRM_ARCHIVE_URL="https://github.com/espocrm/espocrm/releases/download/${ESPOCRM_RELEASE}/EspoCRM-${ESPOCRM_RELEASE}.zip";

# The folder of a site with the plugin's scripts and the site's own values, and the folder of EspoCRM (the document
# root).
readonly ESPOCRM_FILES='workspace-espocrm';
readonly ESPOCRM_CODE='espocrm';

# The team the default accounts work in, and the one kept to the owner and the sales user.
readonly ESPOCRM_TEAM='Support';
readonly ESPOCRM_PRIVATE_TEAM='Sales';

# The free memory a build asks for, in MB: Apache and PHP, beside MariaDB.
readonly ESPOCRM_MEMORY_MB=768;

# The project's PHP and database: EspoCRM 10.1 asks for PHP 8.3 to 8.5 and MySQL or MariaDB.
readonly ESPOCRM_PHP='8.3';
readonly ESPOCRM_DATABASE='mariadb:11.4';

# The default accounts, the ones a scenario logs in as: EspoCRM's users, by their user name. The owner is an
# administrator (both teams); the developer is a case agent of Support; sales is a case agent of Sales only; the viewer
# reads Support's cases without changing them. EspoCRM shows a user's full name in its menu. Accounts are
# configuration, made once on the site; a test suite never creates or deletes one. The workspace account, EspoCRM's
# administrator made with --install, is not in this list.
function set_espocrm_users() {
  users=(owner developer sales viewer);
  local user ;
  for user in "${users[@]}" ; do
    printf -v "user_${user}_name" '%s' "${user}" ;
    printf -v "user_${user}_mail" '%s' "${user}@example.com" ;
    printf -v "user_${user}_password" '%s' 'dD.123123ddd' ;
    printf -v "user_${user}_fullname" '%s' "${user^} Test" ;
    printf -v "user_${user}_role" '%s' "${user}" ;
  done
}

# The runtime of the project in this folder, or of a new build (--runtime, else the workspace's setting, else DDEV).
function espocrm_runtime() {
  if declare -f runtime_of > /dev/null ; then runtime_of "$@" ; else echo 'ddev' ; fi
}

# The address of the site in this folder (or of a new build named PROJECT_NAME, on DDEV); on another runtime the one
# the runtime gives it.
function espocrm_url() {
  if [ "$(espocrm_runtime)" != 'ddev' ] && declare -f rt_url > /dev/null ; then rt_url ; return ; fi
  echo "https://${1:-${PROJECT_NAME}}.ddev.site" ;
}

# Is this folder an EspoCRM site of this plugin? On DDEV the builder leaves .ddev/config.espocrm.yaml in it; on another
# runtime the project carries the plugin's claim.
function espocrm_is_project() {
  local project_path="$1" ;
  [ -f "${project_path}/.ddev/config.espocrm.yaml" ] && return 0 ;
  if declare -f rt_is_platform > /dev/null ; then rt_is_platform "${project_path}" espocrm ; return $? ; fi
  return 1 ;
}

# Go to the project a tool was asked about, or say why not.
function espocrm_enter_project() {
  local project_path="${WORKSPACE_ROOT}/${doc_name}/${PROJECT_NAME}";
  if [ ! -d "${project_path}" ] ; then
    echo "No project ${PROJECT_NAME} in ${WORKSPACE_ROOT}/${doc_name}." ;
    return 1 ;
  fi
  if ! espocrm_is_project "${project_path}" ; then
    echo "${doc_name}/${PROJECT_NAME} is not an EspoCRM site of this plugin." ;
    return 1 ;
  fi
  espocrm_refresh_files "${project_path}" || return 1 ;
  cd "${project_path}" || return 1 ;
}

# The site's copies of the plugin's scripts, brought up to the installed plugin's, so a plugin updated with --install
# reaches the sites built before it.
function espocrm_refresh_files() {
  local project_path="$1" from="${WORKSPACE_SCRIPTS}/plugins/espocrm" f ;
  [ -d "${project_path}/${ESPOCRM_FILES}" ] || return 0 ;
  for f in espocrm-site.php espocrm-install.php ; do
    if [ -f "${from}/${f}" ] && ! cmp -s "${from}/${f}" "${project_path}/${ESPOCRM_FILES}/${f}" ; then
      cp "${from}/${f}" "${project_path}/${ESPOCRM_FILES}/${f}" || return 1 ;
    fi
  done
}

# The free memory of this machine, in MB (what the kernel says is available).
function espocrm_free_memory() {
  awk '/^MemAvailable:/ { print int($2 / 1024) }' /proc/meminfo 2>/dev/null ;
}

# EspoCRM's release archive (with retries; a download that stalls is given up and tried again), checked against the
# sha256 this plugin pins before anything is unpacked, then unpacked into the project's espocrm/ (data/ and custom/
# of a site that has them stay, for --upgrade). The archive is removed once unpacked.
function espocrm_fetch() {
  local project_path="$1" zip="$1/EspoCRM-${ESPOCRM_RELEASE}.zip" i ;
  echo "Fetching EspoCRM ${ESPOCRM_RELEASE} (its release archive, checked against sha256 ${ESPOCRM_SHA256:0:12}…)." ;
  for i in 1 2 3 4 5 ; do
    curl -sfL --connect-timeout 30 --speed-limit 1000 --speed-time 60 -o "${zip}" "${ESPOCRM_ARCHIVE_URL}" < /dev/null && break ;
    [ "${i}" = 5 ] && { rm -f "${zip}" ; echo "EspoCRM's release archive could not be fetched from ${ESPOCRM_ARCHIVE_URL}." ; return 1 ; } ;
    sleep 5 ;
  done
  if [ "$(sha256sum "${zip}" | cut -d' ' -f1)" != "${ESPOCRM_SHA256}" ] ; then
    rm -f "${zip}" ;
    echo "EspoCRM's release archive is not the one this plugin pins (sha256 ${ESPOCRM_SHA256}): nothing was unpacked." ;
    return 1 ;
  fi
  python3 - "${zip}" "${project_path}/${ESPOCRM_CODE}" "EspoCRM-${ESPOCRM_RELEASE}/" <<'PYEOF' || { rm -f "${zip}" ; echo "EspoCRM's release archive could not be unpacked." ; return 1 ; }
import os, stat, sys, zipfile
archive, target, top = sys.argv[1:4]
keep = ('data/', 'custom/')
os.makedirs(target, exist_ok=True)
with zipfile.ZipFile(archive) as z:
    for info in z.infolist():
        if not info.filename.startswith(top):
            continue
        rel = info.filename[len(top):]
        if not rel or '..' in rel.split('/') or rel.startswith('/'):
            continue
        path = os.path.join(target, rel)
        if rel.startswith(keep) and os.path.exists(path):
            continue
        if info.is_dir():
            os.makedirs(path, exist_ok=True)
            continue
        os.makedirs(os.path.dirname(path), exist_ok=True)
        with z.open(info) as src, open(path, 'wb') as dst:
            dst.write(src.read())
        mode = (info.external_attr >> 16) & 0o777
        if mode:
            os.chmod(path, mode)
PYEOF
  rm -f "${zip}" ;
}

# Write the project's files: the plugin's scripts and, on DDEV, the claim (.ddev/config.espocrm.yaml); on another
# runtime the plugin's claim.
function espocrm_write_config() {
  local project_path="$1" runtime="${2:-ddev}" ;
  local from="${WORKSPACE_SCRIPTS}/plugins/espocrm" f ;
  for f in espocrm-site.php espocrm-install.php ; do
    if [ ! -f "${from}/${f}" ] ; then
      echo "${f} is not in ${from}: install the plugin (plugins.sh --install espocrm)." ;
      return 1 ;
    fi
  done
  mkdir -p "${project_path}/${ESPOCRM_FILES}" || return 1 ;
  cp "${from}/espocrm-site.php" "${from}/espocrm-install.php" "${project_path}/${ESPOCRM_FILES}/" || return 1 ;
  if [ "${runtime}" != 'ddev' ] ; then
    ( cd "${project_path}" && rt_claim espocrm ) || return 1 ;
    return 0 ;
  fi
  cat > "${project_path}/.ddev/config.espocrm.yaml" <<YAMLEOF
# EspoCRM in this project: its release ${ESPOCRM_RELEASE} in ../${ESPOCRM_CODE} (the document root), the site's own
# values in ../${ESPOCRM_FILES}/env. Written by the EspoCRM builder of the workspace; build again rather than editing.
web_environment:
  - ESPOCRM_RELEASE=${ESPOCRM_RELEASE}
YAMLEOF
}

# The site's own values (workspace-espocrm/env, which only you can read): its release and its address.
function espocrm_write_env() {
  local project_path="$1" base_url="$2" ;
  ( umask 077 && cat > "${project_path}/${ESPOCRM_FILES}/env" <<ENVEOF
# The values of this EspoCRM site, made by the EspoCRM builder of the workspace; never printed.
ESPOCRM_RELEASE=${ESPOCRM_RELEASE}
ESPOCRM_URL=${base_url}
ENVEOF
  ) ;
}

# Run a command line in the web container, in EspoCRM's folder; what is piped in reaches it.
function espocrm_exec() {
  ddev exec "cd /var/www/html/${ESPOCRM_CODE} && ${1}" ;
}

# The answer of EspoCRM's front page, asked in the web container under the site's own host name and scheme, as the
# router would send it: 200 once the site is up (a 302 to its installer before it is installed).
function espocrm_probe() {
  local url host scheme ;
  url="$(espocrm_url)" ;
  scheme="${url%%://*}" ;
  host="$(echo "${url}" | sed -e 's|^[a-z]*://||' -e 's|[:/].*$||')" ;
  ddev exec "curl -s -o /dev/null -m 15 -H 'Host: ${host}' -H 'X-Forwarded-Proto: ${scheme}' -w '%{http_code}' http://127.0.0.1/" < /dev/null 2>/dev/null | tr -d '\r' | tail -1 ;
}

# Wait until the site answers, in the project's folder: up to five minutes.
function espocrm_wait() {
  local attempt code="" ;
  for attempt in $(seq 1 100) ; do
    code="$(espocrm_probe)" ;
    { [ "${code}" = '200' ] || [ "${code}" = '302' ] ; } && return 0 ;
    sleep 3 ;
  done
  echo "EspoCRM did not answer (its front page: ${code:-none}); the end of the web server's log:" ;
  ddev logs --tail 40 < /dev/null 2>/dev/null ;
  return 1 ;
}

# Run a verb of espocrm-site.php with EspoCRM's own application in the web container. A payload (users, passwords)
# travels on the input, never on a command line.
function espocrm_site() {
  espocrm_exec "php /var/www/html/${ESPOCRM_FILES}/espocrm-site.php $1 /var/www/html/${ESPOCRM_CODE}" ;
}

# The release the site runs, as EspoCRM's own config says it.
function espocrm_version() {
  local dir="${WORKSPACE_ROOT}/${doc_name}/${PROJECT_NAME}/${ESPOCRM_CODE}" v ;
  v="$(sed -n "s/^[[:space:]]*'version'[[:space:]]*=>[[:space:]]*'\([^']*\)'.*/\1/p" "${dir}/data/config.php" 2>/dev/null | head -n 1)" ;
  [ -n "${v}" ] || v="$(sed -n "s/^[[:space:]]*'version'[[:space:]]*=>[[:space:]]*'\([^']*\)'.*/\1/p" "${dir}/application/Espo/Resources/defaults/config.php" 2>/dev/null | head -n 1)" ;
  echo "${v}" ;
}

# Is EspoCRM installed in this project?
function espocrm_installed() {
  grep -q "'isInstalled' => true" "${ESPOCRM_CODE}/data/config-internal.php" 2>/dev/null ;
}

# EspoCRM's own installer, in the web container: its actions in its order (step1, setupConfirmation, checkPermission,
# saveSettings, buildDatabase, createUser, savePreferences, finish), run by the plugin's espocrm-install.php with the
# answers read from a file only its owner can read (the administrator's password is in it); the file is removed once
# the last action has run, or one stops. The workspace account becomes EspoCRM's administrator.
function espocrm_install() {
  local base_url="$1" answers="${ESPOCRM_FILES}/answers.json" action ;
  ( umask 077 && ESPOCRM_ADMIN_NAME="${account_name}" ESPOCRM_ADMIN_PASSWORD="${account_pass}" python3 - "${base_url%/}" > "${answers}" <<'PYEOF'
import json, os, sys
db = {"host-name": "db", "db-name": "db", "db-user-name": "db", "db-user-password": "db", "db-platform": "Mysql"}
print(json.dumps({
  "step1": {"user-lang": "en_US", "license-agree": "1"},
  "setupConfirmation": db,
  "checkPermission": {},
  "saveSettings": dict(db, **{"site-url": sys.argv[1], "default-permissions-user": "www-data", "default-permissions-group": "www-data", "user-lang": "en_US"}),
  "buildDatabase": {},
  "createUser": {"user-name": os.environ["ESPOCRM_ADMIN_NAME"], "user-pass": os.environ["ESPOCRM_ADMIN_PASSWORD"]},
  "savePreferences": {"dateFormat": "YYYY-MM-DD", "timeFormat": "HH:mm", "timeZone": "UTC", "weekStart": "1", "defaultCurrency": "USD", "thousandSeparator": ",", "decimalMark": ".", "language": "en_US"},
  "finish": {},
}))
PYEOF
  ) || { rm -f "${answers}" ; echo "The installer's answers could not be written." ; return 1 ; } ;
  for action in step1 setupConfirmation checkPermission saveSettings buildDatabase createUser savePreferences finish ; do
    if ! espocrm_exec "php /var/www/html/${ESPOCRM_FILES}/espocrm-install.php /var/www/html/${ESPOCRM_CODE} /var/www/html/${answers} ${action}" < /dev/null 2>&1 \
        | tr -d '\r' | sed -e 's/\x1b\[[0-9;]*[a-zA-Z]//g' | grep -q "^ok ${action}$" ; then
      rm -f "${answers}" ;
      echo "EspoCRM's installer stopped at ${action}." ;
      return 1 ;
    fi
  done
  rm -f "${answers}" ;
  espocrm_installed || { echo "EspoCRM's installer finished, but EspoCRM does not say it is installed." ; return 1 ; } ;
}

# The roles, as the accounts verb takes them: a case agent works its team's cases (create, read, edit, the stream) and
# assigns them within its team; a case viewer reads its team's cases and their stream, and posts, without changing
# them. Both read their team's accounts, contacts and users.
function espocrm_json_roles() {
  cat <<'JSONEOF'
{"Case agent": {"assignmentPermission": "team", "userPermission": "team", "User": {"read": "team"},
   "Case": {"create": "yes", "read": "team", "edit": "team", "delete": "no", "stream": "team"},
   "Account": {"create": "no", "read": "team", "edit": "no", "delete": "no", "stream": "team"},
   "Contact": {"create": "no", "read": "team", "edit": "no", "delete": "no", "stream": "team"}},
 "Case viewer": {"assignmentPermission": "no", "userPermission": "team", "User": {"read": "team"},
   "Case": {"create": "no", "read": "team", "edit": "no", "delete": "no", "stream": "team"},
   "Account": {"create": "no", "read": "team", "edit": "no", "delete": "no", "stream": "team"},
   "Contact": {"create": "no", "read": "team", "edit": "no", "delete": "no", "stream": "team"}}}
JSONEOF
}

# The teams, the roles and the default accounts (set_espocrm_users) as the JSON of the accounts verb: rows travel in
# ESPOCRM_ROWS.
function espocrm_json_accounts() {
  local user user_name user_mail user_password user_fullname user_role rows="" ;
  for user in "${users[@]}" ; do
    user_name="user_${user}_name"; user_mail="user_${user}_mail"; user_password="user_${user}_password"; user_fullname="user_${user}_fullname"; user_role="user_${user}_role";
    rows="${rows}${!user_name}"$'\x1f'"${!user_mail}"$'\x1f'"${!user_password}"$'\x1f'"${!user_fullname}"$'\x1f'"${!user_role}"$'\x1e' ;
  done
  ESPOCRM_ROWS="${rows}" ESPOCRM_ROLES="$(espocrm_json_roles)" python3 - "${ESPOCRM_TEAM}" "${ESPOCRM_PRIVATE_TEAM}" <<'PYEOF'
import json, os, sys
support, private = sys.argv[1:3]
teams = {"owner": [support, private], "developer": [support], "sales": [private], "viewer": [support]}
roles = {"owner": [], "developer": ["Case agent"], "sales": ["Case agent"], "viewer": ["Case viewer"]}
users = []
for line in os.environ["ESPOCRM_ROWS"].split("\x1e"):
    if line:
        name, email, password, fullname, role = line.split("\x1f")
        first, _, last = fullname.partition(" ")
        users.append({"userName": name, "email": email, "password": password, "first": first, "last": last or "Test",
                      "type": "admin" if role == "owner" else "regular", "teams": teams.get(role, [support]), "roles": roles.get(role, ["Case viewer"])})
print(json.dumps({"teams": [support, private], "roles": json.loads(os.environ["ESPOCRM_ROLES"]), "users": users}))
PYEOF
}

# The sample cases: an account, cases in both teams with an assignee, posts on their stream, and EspoCRM's statuses
# (Assigned, New, Closed, Pending).
function espocrm_json_sample() {
  python3 - "${ESPOCRM_TEAM}" "${ESPOCRM_PRIVATE_TEAM}" <<'PYEOF'
import json, sys
support, private = sys.argv[1:3]
acc = "Webship Customer"
cases = [
    {"name": "The login page does not keep the user name", "description": "After a wrong password the form is empty again.",
     "account": acc, "teams": [support], "by": "owner", "assignee": "developer", "status": "Assigned",
     "posts": [{"by": "developer", "text": "Reproduced on the test site."}, {"by": "owner", "text": "The session cookie is set too late."}]},
    {"name": "Exported reports have no date", "description": "The CSV export has no date column.", "account": acc, "teams": [support], "by": "owner"},
    {"name": "Attachments larger than 2 MB fail", "description": "A 3 MB file gives an error page.", "account": acc, "teams": [support],
     "by": "owner", "assignee": "developer", "status": "Closed", "posts": [{"by": "developer", "text": "Fixed in the upload settings."}]},
    {"name": "The upload error page has no way back", "description": "The error page has no link back to the form.", "account": acc,
     "teams": [support], "by": "owner", "assignee": "owner", "status": "Pending"},
    {"name": "The release checklist of the site", "description": "The checklist for the next release.", "account": acc,
     "teams": [private], "by": "owner", "assignee": "sales", "status": "Assigned"},
]
print(json.dumps({"accounts": [{"name": acc, "teams": [support, private]}], "cases": cases}))
PYEOF
}

# Build an EspoCRM site from nothing: the project and EspoCRM's release; with --install EspoCRM's own installer, the
# workspace account its administrator; with --add-users the teams, the roles and the default users; with
# --sample-content their cases. Without --install the site is left at EspoCRM's own web installer, for a person.
function espocrm_build() {
  trim_project_name ;
  local release="${ESPOCRM_VERSION:-${site_espocrm_release:-${ESPOCRM_RELEASE}}}" ;
  local project_path="${WORKSPACE_ROOT}/${doc_name}/${PROJECT_NAME}" ;
  local runtime ; runtime="$(cd "${WORKSPACE_ROOT}/${doc_name}" && espocrm_runtime)" ;

  case "${runtime}" in
    ddev|docker|podman|kubernetes) ;;
    *) echo "EspoCRM builds on DDEV, Docker Compose, Podman and Kubernetes for now (--runtime ddev, docker, podman or kubernetes), not on ${runtime}: that runtime is not proven for it yet. Nothing was changed." ; exit 1 ;;
  esac
  if [ "${runtime}" != 'ddev' ] && ! declare -f rt_claim > /dev/null ; then
    echo "--runtime ${runtime} needs a Webship Workspace whose runtimes know a platform's projects (rt_claim): update the workspace, or build on DDEV. Nothing was changed." ;
    exit 1 ;
  fi
  if [ "${release}" != "${ESPOCRM_RELEASE}" ] ; then
    echo "This plugin builds EspoCRM ${ESPOCRM_RELEASE}, the release it pins (its archive's sha256 ${ESPOCRM_SHA256:0:12}…), not ${release}. Nothing was changed." ;
    exit 1 ;
  fi
  if [ "${ADD_USERS}" == 'yes' ] && [ "${INSTALL}" != 'yes' ] ; then
    echo "--add-users needs --install: the default accounts go into the site --install sets up." ;
    exit 1 ;
  fi
  if [ "${SAMPLE_CONTENT}" == 'yes' ] && [ "${ADD_USERS}" != 'yes' ] ; then
    echo "--sample-content needs --add-users: the sample cases are worked by the default users." ;
    exit 1 ;
  fi
  if [ ${#PROJECT_NAME} -gt 40 ] || ! [[ "${PROJECT_NAME}" =~ ^[a-z0-9][a-z0-9-]*$ ]] ; then
    echo "The project name ${PROJECT_NAME} must be small letters, digits and dashes (its address and its containers take it). Nothing was changed." ;
    exit 1 ;
  fi
  local free ; free="$(espocrm_free_memory)" ;
  if [ -n "${free}" ] && [ "${free}" -lt "${ESPOCRM_MEMORY_MB}" ] ; then
    echo "EspoCRM needs about ${ESPOCRM_MEMORY_MB} MB of free memory (Apache and PHP, and MariaDB); this machine has ${free} MB available now. Stop a site you do not need, then build again. Nothing was changed." ;
    exit 1 ;
  fi

  cd ${WORKSPACE_ROOT}/${doc_name} || exit 1 ;

  # A project of the same name goes first, with its containers and its volumes (EspoCRM's database).
  drop_database ;
  rm -rf "${PROJECT_NAME:?}" ;
  mkdir -p "${PROJECT_NAME}" ;
  cd "${project_path}" || exit 1 ;

  espocrm_fetch "${project_path}" || exit 1 ;
  if [ "${runtime}" = 'ddev' ] ; then
    ddev config --project-type=php --docroot=${ESPOCRM_CODE} --php-version=${ESPOCRM_PHP} --webserver-type=apache-fpm \
      --project-name=${PROJECT_NAME} --database=${ESPOCRM_DATABASE} --nodejs-version=$(ddev_nodejs_version) < /dev/null || exit 1 ;
  else
    # The runtime's own project: Docker Compose, Podman or Kubernetes, through the runtime layer: its php stack.
    ddev config --project-type=php --docroot=${ESPOCRM_CODE} --php-version=${ESPOCRM_PHP} --project-name=${PROJECT_NAME} \
      --database=${ESPOCRM_DATABASE} --auto < /dev/null || exit 1 ;
  fi
  espocrm_write_config "${project_path}" "${runtime}" || exit 1 ;
  local base_url ; base_url="$(espocrm_url)" ;
  espocrm_write_env "${project_path}" "${base_url}" || exit 1 ;

  echo "Starting the project: PHP ${ESPOCRM_PHP} and $(echo "${ESPOCRM_DATABASE}" | sed 's/^mariadb:/MariaDB /')." ;
  ddev_up start -y < /dev/null || exit 1 ;
  espocrm_wait || exit 1 ;

  if [ "${INSTALL}" == 'yes' ] ; then
    echo "Installing EspoCRM with its own installer: the workspace account (${account_name}) as its administrator." ;
    espocrm_install "${base_url}" || exit 1 ;
    espocrm_wait || exit 1 ;
    if [ "${ADD_USERS}" == 'yes' ] ; then
      set_espocrm_users ;
      add_espocrm_users || exit 1 ;
      cd "${project_path}" || exit 1 ;
      if [ "${SAMPLE_CONTENT}" == 'yes' ] ; then
        echo "Adding the sample content: an account and cases in ${ESPOCRM_TEAM} and ${ESPOCRM_PRIVATE_TEAM}, with an assignee, posts and statuses." ;
        espocrm_json_sample | espocrm_site sample || exit 1 ;
      fi
      users=() ;
    fi
    echo "${doc_name} ${PROJECT_NAME} has been installed: EspoCRM $(espocrm_version) (its release archive, sha256 ${ESPOCRM_SHA256:0:12}…).";
    echo "The site: ${base_url}" ;
    echo "The workspace account logs in as ${account_name}, the CRM's administrator." ;
  else
    echo "${doc_name} ${PROJECT_NAME} is ready at ${base_url%/}/install: EspoCRM's own web installer, for a person to fill in." ;
    echo "Build it again with --install (and --add-users) for the workspace account as its administrator and the default accounts.";
  fi

  if [ "${LAUNCH}" == 'yes' ] ; then
    ddev launch ;
  fi

  cd ${WORKSPACE_ROOT}/${doc_name};
}

# Make the default accounts, or give them back their names, passwords, teams and roles. The list is loaded by the
# caller (set_espocrm_users): the core's add_users, the builder, the tool.
function add_espocrm_users() {
  espocrm_enter_project || return 1 ;
  local user user_name user_mail user_password user_role ;
  for user in "${users[@]}" ; do
    user_name="user_${user}_name"; user_mail="user_${user}_mail"; user_password="user_${user}_password"; user_role="user_${user}_role";
    echo " ---------------------------------------------------------------- ";
    echo "      User name: ${!user_name}";
    echo "      User mail: ${!user_mail}";
    echo "  User password: ${!user_password}";
    echo "      User role: ${!user_role}";
    echo " ================================================================= ";
  done
  espocrm_json_accounts | espocrm_site accounts > /dev/null ;
  local status=$? ;
  # EspoCRM keeps what a role allows in its cache.
  espocrm_exec "php command.php clear-cache" < /dev/null > /dev/null 2>&1 ;
  cd ${WORKSPACE_ROOT}/${doc_name};
  return ${status} ;
}

# Keep the default accounts from logging in (their work stays): users made inactive; never the workspace account.
function cancel_espocrm_users() {
  espocrm_enter_project || return 1 ;
  local user user_name names=() ;
  for user in "${users[@]}" ; do
    user_name="user_${user}_name";
    echo " ---------------------------------------------------------------- ";
    echo "      User name: ${!user_name}";
    echo " ================================================================= ";
    names+=("${!user_name}") ;
  done
  python3 -c 'import json, sys; print(json.dumps({"users": sys.argv[1:]}))' "${names[@]}" | espocrm_site cancel ;
  local status=$? ;
  cd ${WORKSPACE_ROOT}/${doc_name};
  return ${status} ;
}

# Point the dashboard's EspoCRM (core/config/plugin.espocrm.settings.yml) at this site, as a person of it: EspoCRM makes
# that person's API user ("api-<user name>", HMAC, the person's roles and teams), whose key and secret go into the
# settings file with the site and its address; the file only you can read, the key and the secret never on a screen,
# in a log or on a command line. Team Support becomes the default scope when none was set. A new --connect makes a new
# secret: the one before stops working.
function espocrm_connect() {
  local person="$1" settings="${WORKSPACE_CONFIG}/plugin.espocrm.settings.yml" keyfile="${ESPOCRM_FILES}/connect.json" ;
  if ! [[ "${person}" =~ ^[A-Za-z0-9._@-]+$ ]] ; then echo "--connect takes the user name of a person of the site." ; return 1 ; fi
  if [ ! -f "${settings}" ] ; then echo "No ${settings}: install the plugin first (plugins.sh --install espocrm)." ; return 1 ; fi
  rm -f "${keyfile}" ;
  if ! python3 -c 'import json, sys; print(json.dumps({"person": sys.argv[1], "file": sys.argv[2]}))' "${person}" "/var/www/html/${keyfile}" \
      | espocrm_site api-user 2>/dev/null | tr -d '\r' | grep -q '^{"ok":true' ; then
    rm -f "${keyfile}" ;
    echo "EspoCRM does not know ${person} as an active user: nothing was changed." ;
    return 1 ;
  fi
  python3 - "${settings}" "${keyfile}" "${doc_name}/${PROJECT_NAME}" "$(espocrm_url)" "${person}" "${ESPOCRM_TEAM}" <<'PYEOF' || { rm -f "${keyfile}" ; return 1 ; }
import json, os, re, sys
path, keyfile, site, url, person, scope = sys.argv[1:7]
keys = json.load(open(keyfile))
text = open(path).read()
def put(text, key, value):
    line = '%s: %s' % (key, value)
    if re.search(r'^%s:.*$' % key, text, re.M):
        return re.sub(r'^%s:.*$' % key, lambda m: line, text, count=1, flags=re.M)
    return text.rstrip('\n') + '\n' + line + '\n'
quote = lambda s: '"%s"' % s.replace('\\', '\\\\').replace('"', '\\"')
text = put(text, 'site', quote(site))
text = put(text, 'url', url)
text = put(text, 'username', quote(person))
text = put(text, 'api_key', quote(keys['apiKey']))
text = put(text, 'secret_key', quote(keys['secretKey']))
if not re.search(r'^default_scope:[ \t]*[^ \t\n"]', text, re.M) and not re.search(r'^default_scope:[ \t]*"[^"]', text, re.M):
    text = put(text, 'default_scope', quote(scope))
fd = os.open(path + '.new', os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
with os.fdopen(fd, 'w') as f:
    f.write(text)
os.replace(path + '.new', path)
PYEOF
  rm -f "${keyfile}" ;
  echo "The dashboard works the cases of ${doc_name}/${PROJECT_NAME} as api-${person} now (EspoCRM's API user for ${person}, with ${person}'s roles and teams): its key and secret are in ${settings} (not shown here), and team ${ESPOCRM_TEAM} is the default scope." ;
}

# Bring the site to the release this plugin pins: EspoCRM's release archive unpacked again (its data/ and custom/
# stay), then EspoCRM's own rebuild and cache clearing.
function espocrm_upgrade() {
  local project_path="${WORKSPACE_ROOT}/${doc_name}/${PROJECT_NAME}" ;
  echo "Bringing EspoCRM to ${ESPOCRM_RELEASE} (its release archive, sha256 ${ESPOCRM_SHA256:0:12}…)." ;
  espocrm_fetch "${project_path}" || return 1 ;
  espocrm_exec "php command.php rebuild" < /dev/null 2>&1 | tr -d '\r' | tail -n 2 ;
  espocrm_exec "php command.php clear-cache" < /dev/null > /dev/null 2>&1 ;
  espocrm_wait > /dev/null && echo "EspoCRM $(espocrm_version) answers again." ;
}

# What cmd-tools-espocrm-cli.sh does: the first of --add-users, --cancel-users, --sample-content, --tidy, --connect,
# --upgrade that was asked for; with none of them, what the site is, its counts and its cases.
function espocrm_cli_tool() {
  trim_project_name ;
  espocrm_enter_project || exit 1 ;

  [ "$(espocrm_probe)" = '200' ] || ddev start -y < /dev/null > /dev/null || exit 1 ;
  espocrm_wait > /dev/null || { echo "EspoCRM of ${PROJECT_NAME} does not answer; start it again (ddev restart in ${doc_name}/${PROJECT_NAME})." ; exit 1 ; } ;

  set_espocrm_users ;
  if [ "${ADD_USERS}" == 'yes' ] ; then
    add_espocrm_users ;
  elif [ "${CANCEL_USERS}" == 'yes' ] ; then
    cancel_espocrm_users ;
  elif [ "${SAMPLE_CONTENT}" == 'yes' ] ; then
    espocrm_json_sample | espocrm_site sample ;
  elif [ "${TIDY}" == 'yes' ] ; then
    # What a test run that was stopped half way left: its cases ("Webship test …"), with their stream.
    echo '{}' | espocrm_site tidy ;
  elif [ "${CONNECT}" != '_none_' ] ; then
    espocrm_connect "${CONNECT}" ;
  elif [ "${UPGRADE}" == 'yes' ] ; then
    espocrm_upgrade ;
  else
    echo "${doc_name}/${PROJECT_NAME}: EspoCRM $(espocrm_version)" ;
    echo "  the site:  $(espocrm_url)" ;
    echo "  its counts: $(echo '{}' | espocrm_site counts 2>/dev/null | tr -d '\r' | tail -n 1)" ;
    echo "" ;
    echo '{}' | espocrm_site list ;
  fi
  cd ${WORKSPACE_ROOT}/${doc_name};
}

# The step pack in the testing stack of an EspoCRM site. The core's testing_configure calls this in the project folder
# once webship-js is scaffolded and before the dependencies are installed; for a project that is not one of this
# plugin's it changes nothing.
#
# It adds the pack to package.json, lists its step definitions in cucumber.js after webship-js's own, gives cucumber.js
# the tags that keep the pack's assertions that must fail out of a normal run, the user that prepares and removes test
# content (manager: the owner), the team the steps work in when they name none, and the users registry of the default
# accounts (a handle a scenario reads, mapped to an account; never the workspace account), and writes a first feature
# when the project has none of its own. Every part is skipped when it is already there, so a second run adds what the
# first missed and never resets a suite.
function testing_configure_espocrm() {
  local project_path="$1";
  espocrm_is_project "${project_path}" || return 0 ;
  if [ ! -f "${project_path}/cucumber.js" ] || [ ! -f "${project_path}/package.json" ] ; then
    echo "  EspoCRM: cucumber.js is not here yet — run the testing setup again once webship-js is scaffolded." ;
    return 1 ;
  fi

  echo "Adding the EspoCRM step pack (${ESPOCRM_STEPS_PACKAGE} ${ESPOCRM_STEPS_VERSION}).";
  set_espocrm_users ;
  # EspoCRM logs in with the user name, and shows a user's full name in its menu.
  local registry="" user user_name user_password user_fullname ;
  for user in "${users[@]}" ; do
    user_name="user_${user}_name"; user_password="user_${user}_password"; user_fullname="user_${user}_fullname";
    registry="${registry}${user}|${!user_name}|${!user_password}|${!user_fullname}"$'\n' ;
  done

  local address ;
  address="$(cd "${project_path}" && espocrm_url "$(sed -n 's/^name:[[:space:]]*"\{0,1\}\([A-Za-z0-9._-]*\)"\{0,1\}[[:space:]]*$/\1/p' .ddev/config.yaml 2>/dev/null | head -n 1)")" ;

  python3 - "${project_path}" "${ESPOCRM_STEPS_PACKAGE}" "${ESPOCRM_STEPS_VERSION}" 'ESPOCRM' "${registry}" "${address}" "${ESPOCRM_TEAM}" <<'PYEOF' || return 1
import json, re, sys

project, pack, version, prefix, registry, address, team = sys.argv[1:8]

# package.json: the pack as a dev dependency, at the release line this plugin was proven on.
pkg_file = project + '/package.json'
pkg = json.load(open(pkg_file))
if pack not in pkg.get('dependencies', {}) and pack not in pkg.get('devDependencies', {}):
    pkg.setdefault('devDependencies', {})[pack] = version
    open(pkg_file, 'w').write(json.dumps(pkg, indent=4) + '\n')
    print('  package.json: %s %s' % (pack, version))

cucumber_file = project + '/cucumber.js'
src = open(cucumber_file).read()
before = src

if ('node_modules/%s/' % pack) not in src:
    line = "'node_modules/%s/tests/step-definitions/**/*.js'," % pack
    core = re.search(r"^([ \t]*)'node_modules/webship-js/tests/step-definitions/[^']*',.*$", src, re.M)
    opening = re.search(r"^([ \t]*)require:[ \t]*\[[ \t]*$", src, re.M)
    if core:
        src = src[:core.end()] + '\n' + core.group(1) + line + src[core.end():]
    elif opening:
        src = src[:opening.end()] + '\n' + opening.group(1) + '  ' + line + src[opening.end():]
    else:
        sys.exit("  cucumber.js has no require list this can add to. Add this line to it:\n    " + line)
    print('  cucumber.js: the step definitions of %s' % pack)

if not re.search(r"^[ \t]*tags:", src, re.M):
    default = re.search(r"^([ \t]*)default:[ \t]*\{[ \t]*$", src, re.M)
    if default:
        pad = default.group(1) + '  '
        block = [
            pad + "// The pack's assertions that must fail are no part of a normal run.",
            pad + "tags: process.env.CUCUMBER_TAGS || 'not @wip and not @must-fail',",
        ]
        src = src[:default.end()] + '\n' + '\n'.join(block) + src[default.end():]
        print('  cucumber.js: the tags that keep the assertions that must fail out of a normal run')

world = re.search(r"^([ \t]*)worldParameters:[ \t]*\{[ \t]*$", src, re.M)
if not world:
    sys.exit("  cucumber.js has no worldParameters block to add the users registry to.")
pad = world.group(1) + '  '
additions = []
if not re.search(r"^[ \t]*manager:", src, re.M):
    additions += [
        pad + "// The user that prepares and removes test content: the owner, who administers the CRM.",
        pad + "manager: process.env.MANAGER || 'owner',",
    ]
if not re.search(r"^[ \t]*team:", src, re.M):
    additions += [
        pad + "// The team a case is made in when a step names none.",
        pad + "team: process.env.TEAM || '%s'," % team,
    ]
if not re.search(r"^[ \t]*users:[ \t]*\{", src, re.M):
    rows = [r.split('|') for r in registry.splitlines() if r.strip()]
    additions += [
        pad + "// The users registry: a handle a scenario reads, mapped to an account of the site (the default accounts:",
        pad + "// cmd-tools-espocrm-cli.sh --add-users). Override one with %s_<HANDLE>_USER and %s_<HANDLE>_PASSWORD." % (prefix, prefix),
        pad + "users: {",
    ]
    for handle, login, password, display in rows:
        env = '%s_%s' % (prefix, handle.upper())
        additions.append(pad + "  %s: { username: process.env.%s_USER || '%s', password: process.env.%s_PASSWORD || '%s', name: '%s' }," % (handle, env, login, env, password, display))
    additions.append(pad + "},")
    print('  cucumber.js: the users registry (%s)' % ', '.join(r[0] for r in rows))
if additions:
    src = src[:world.end()] + '\n' + '\n'.join(additions) + src[world.end():]
    print('  cucumber.js: the managing user and the team of the steps')

# The address the suite opens when LAUNCH_URL is not set: the placeholder of the scaffold becomes the site's.
placeholder = "process.env.LAUNCH_URL || 'http://localhost:8080'"
if placeholder in src:
    src = src.replace(placeholder, "process.env.LAUNCH_URL || '%s'" % address)
    print('  cucumber.js: the address of the site (%s)' % address)

if src != before:
    open(cucumber_file, 'w').write(src)
PYEOF

  # A first feature, when the project has none for the site yet.
  local feature="${WORKSPACE_SCRIPTS}/plugins/espocrm/site.feature" ;
  if [ -f "${feature}" ] && [ ! -f "${project_path}/tests/features/site.feature" ] ; then
    mkdir -p "${project_path}/tests/features" && cp "${feature}" "${project_path}/tests/features/site.feature" \
      && echo "  tests/features/site.feature: a first feature for the cases of the CRM" ;
  fi

  # The scenarios log in as the default accounts and read the sample cases: make sure the site has them, once it
  # answers again (installing the testing stack may restart the project).
  if ! ( cd "${project_path}" && espocrm_wait > /dev/null 2>&1 ) ; then
    echo "  EspoCRM does not answer: is the site running (ddev start in ${project_path})? The default accounts and the sample content were not checked." ;
  elif ! ( cd "${project_path}" && add_espocrm_users > /dev/null 2>&1 ) ; then
    echo "  The default accounts could not be written (bash cmd-tools-espocrm-cli.sh <site> --add-users says why)." ;
  elif ! ( cd "${project_path}" && espocrm_json_sample | espocrm_site sample > /dev/null 2>&1 ) ; then
    echo "  The sample content could not be written (bash cmd-tools-espocrm-cli.sh <site> --sample-content says why)." ;
  else
    echo "  the default accounts and the sample content are on the site (${users[*]})" ;
  fi
}
