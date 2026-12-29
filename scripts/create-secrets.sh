#!/usr/bin/env bash
# Creates the Secrets that the Liquio chart expects when secrets.createSecrets is false.
# It only creates. If any of the Secrets exists, it changes nothing and exits.
# Secrets are passed to other programs through the environment, files and standard input only.
# Run it with --help for the variables it reads.
set +ax
set -euo pipefail
umask 077
# The passwords and the typed answers must not reach the environment of kubectl.
export -n POSTGRES_PASSWORD RABBITMQ_PASSWORD answer repeated

usage() {
  cat <<'USAGE'
Usage: create-secrets.sh [-h|--help]

Creates the 17 Secrets that the Liquio chart needs when you run your own
PostgreSQL, RabbitMQ and Redis servers. The namespace must already exist.
On a terminal it asks for what it needs. A variable that is set and not empty
is used without asking.

  Variable            Default
  KUBECONFIG          what kubectl uses by default (~/.kube/config)
  KUBE_CONTEXT        the current context
  RELEASE             liquio
  NAMESPACE           liquio
  RABBITMQ_SCHEME     amqp (or amqps)
  RABBITMQ_HOST       none, required
  RABBITMQ_PORT       5672, or 5671 for amqps
  RABBITMQ_USER       liquio
  POSTGRES_PASSWORD   none, required
  RABBITMQ_PASSWORD   none, required
  NONINTERACTIVE      false; true asks nothing, not even for confirmation
  NO_COLOR            unset; set it to turn colors off

Passwords are never accepted as arguments.

Exit codes:
  0              all 17 Secrets were created
  1              stopped by an error or by your answer
  129, 130, 143  stopped by a signal (HUP, INT, TERM)
USAGE
}

if [ "$#" -gt 0 ]; then
  if [ "$#" -eq 1 ] && { [ "$1" = -h ] || [ "$1" = --help ]; }; then
    usage
    exit 0
  fi
  printf '%s\n' 'Unknown argument. Run with --help. Passwords are never accepted as arguments.' >&2
  exit 1
fi

# Colors, for each stream only when it is a terminal.
bold='' bold_end='' red='' red_end=''
if [ -z "${NO_COLOR+set}" ]; then
  if [ -t 1 ]; then
    bold=$'\033[1m' bold_end=$'\033[0m'
  fi
  if [ -t 2 ]; then
    red=$'\033[31m' red_end=$'\033[0m'
  fi
fi

# The suffix and the contents of each Secret.
secrets=(
  'admin-api-secret-config|passwords, tokens and signing secrets'
  'ca-certs|authority that signs key files'
  'cabinet-api-secret-config|database password and sign-in secrets'
  'event-secret-config|passwords and tokens'
  'external-reader-secret-config|accepted login'
  'filestorage-secret-config|database password and accepted tokens'
  'gateway-secret-config|passwords and monitoring token'
  'id-secret-config|sign-in secrets and client hashes'
  'infra-secrets|server passwords'
  'manager-secret-config|passwords and monitoring token'
  'monitoring-tokens|tokens for the monitoring routes'
  'notification-secret-config|database password, login and admin password'
  'pdf-generator-secret-config|accepted tokens'
  'persist-link-secret-config|database password, token and link keys'
  'register-secret-config|database password, encryption key and tokens'
  'sign-tool-secret-config|trusted authorities'
  'task-secret-config|passwords, tokens and signing secrets'
)
total=${#secrets[@]}
delete_warning='Only if Liquio was never installed with these Secrets. Deleting the register encryption key makes encrypted records unreadable.'

work=''
step_name=''
attempted=0
created=0
reported=false
context=''

fail() {
  printf '%s%s%s\n' "$red" "$*" "$red_end" >&2
  exit 1
}

step() {
  step_name="[$1/6] $2"
  printf '\n%s%s%s\n' "$bold" "$step_name" "$bold_end"
}

say() {
  printf '      %s\n' "$*"
}

# A kubectl command line for the reader that reaches the same cluster as this run.
cluster_command() {
  local command="kubectl $*"
  [ -z "$context" ] || command="$command --context $(printf '%q' "$context")"
  case "${KUBECONFIG:-}" in
    '') ;;
    *:*) command="KUBECONFIG=$(printf '%q' "$KUBECONFIG") $command" ;;
    *) command="$command --kubeconfig $(printf '%q' "$KUBECONFIG")" ;;
  esac
  printf '%s' "$command"
}

# Prints how to remove what an unfinished run left behind. It deletes nothing itself.
report_partial() {
  local names=() i command
  for ((i = 0; i < attempted; i++)); do
    names+=("$fullname-${secrets[i]%%|*}")
  done
  command="$(cluster_command delete secret "${names[@]}" --namespace "$NAMESPACE")"
  printf '\n%sThe set of Secrets is incomplete. Stopped in step %s.%s\n' "$red" "$step_name" "$red_end"
  printf '%s of %s Secrets were created. These were created, or may exist (the last one tried):\n' "$created" "$total"
  printf '  %s\n' "${names[@]}"
  printf 'To start again, delete them and run the script again.\n'
  printf '%s\n' "$delete_warning"
  printf '  %s --ignore-not-found\n' "$command"
}

cleanup() {
  local status=$?
  trap '' INT TERM HUP
  set +e
  [ -z "$work" ] || rm -rf "$work"
  if [ "$attempted" -gt 0 ] && [ "$created" -lt "$total" ]; then
    report_partial >&2
  elif [ "$status" -ne 0 ] && [ "$attempted" -eq 0 ] && [ "$reported" = false ]; then
    printf 'Nothing was changed.\n' >&2
  fi
}
trap cleanup EXIT
trap 'exit 129' HUP
trap 'exit 130' INT
trap 'exit 143' TERM

NONINTERACTIVE="${NONINTERACTIVE:-false}"
case "$NONINTERACTIVE" in
  true | false) ;;
  *) fail 'NONINTERACTIVE must be true or false.' ;;
esac
interactive=false
if [ "$NONINTERACTIVE" = false ] && [ -t 0 ] && [ -t 2 ]; then
  interactive=true
fi

scheme_source='from environment'
[ -n "${RABBITMQ_SCHEME:-}" ] || scheme_source=default
RABBITMQ_SCHEME="${RABBITMQ_SCHEME:-amqp}"
case "$RABBITMQ_SCHEME" in
  amqp) default_port=5672 ;;
  amqps) default_port=5671 ;;
  *) fail 'RABBITMQ_SCHEME must be amqp or amqps.' ;;
esac

# Reads one line into $answer. $1 is the prompt, $2 is "hidden" for a password.
ask() {
  local status=0
  printf '      %s' "$1" >&2
  if [ "${2:-}" = hidden ]; then
    IFS= read -rs answer || status=$?
    printf '\n' >&2
  else
    IFS= read -r answer || status=$?
  fi
  if [ "$status" -ne 0 ]; then
    printf '\n' >&2
    fail 'End of input.'
  fi
}

# Each check_ function succeeds, or prints what is wrong with $1 and fails.
check_name() {
  local LC_ALL=C
  if [ "${#1}" -gt "$2" ] || ! [[ $1 =~ ^[a-z0-9]([a-z0-9-]*[a-z0-9])?$ ]]; then
    printf "must be 1 to %s lowercase letters, digits and '-', starting and ending with a letter or digit" "$2"
    return 1
  fi
}

check_RELEASE() {
  check_name "$1" 53
}

check_NAMESPACE() {
  check_name "$1" 63
}

check_RABBITMQ_HOST() {
  local LC_ALL=C
  if ! [[ $1 =~ ^[A-Za-z0-9.-]+$ ]]; then
    printf "may contain only letters, digits, '.' and '-' (no scheme, port or spaces)"
    return 1
  fi
}

check_RABBITMQ_PORT() {
  local LC_ALL=C
  if ! [[ $1 =~ ^[0-9]{1,5}$ ]] || ((10#$1 < 1 || 10#$1 > 65535)); then
    printf 'must be a number from 1 to 65535'
    return 1
  fi
}

check_text() {
  local LC_ALL=C
  if [ -z "$1" ] || [[ $1 == *[[:cntrl:]]* ]]; then
    printf 'must not be empty or contain control characters, such as a line break'
    return 1
  fi
}

check_RABBITMQ_USER() {
  check_text "$1"
}

# Sets the variable $1 from the environment, the default $2 or a question with the label $3.
# Sets $1_source to say where the value came from.
setting() {
  local name="$1" default="$2" label="$3" value="${!1:-}" source='from environment' problem
  if [ -z "$value" ] && [ "$interactive" = false ]; then
    value="$default" source=default
  fi
  while true; do
    if [ -n "$value" ]; then
      if problem="$("check_$name" "$value")"; then
        break
      fi
      [ "$interactive" = true ] || fail "$name $problem."
      printf '      %s %s.\n' "$name" "$problem" >&2
    fi
    ask "$label${default:+ [$default]}: "
    value="$answer" source=entered
    if [ -z "$value" ]; then
      value="$default" source=default
      [ -n "$value" ] || printf '      %s is required.\n' "$name" >&2
    fi
  done
  printf -v "$name" '%s' "$value"
  printf -v "${name}_source" '%s' "$source"
}

# Sets the password variable $1, asking twice on a terminal. $2 is the label.
password() {
  local name="$1" label="$2" problem
  if [ -n "${!name:-}" ]; then
    if problem="$(check_text "${!name}")"; then
      return
    fi
    [ "$interactive" = true ] || fail "$name $problem."
    printf '      %s %s.\n' "$name" "$problem" >&2
  fi
  while true; do
    ask "$label: " hidden
    if ! problem="$(check_text "$answer")"; then
      printf '      The password %s.\n' "$problem" >&2
      continue
    fi
    repeated="$answer"
    ask "$label again: " hidden
    [ "$answer" != "$repeated" ] || break
    printf '      The passwords differ. Try again.\n' >&2
  done
  printf -v "$name" '%s' "$answer"
  answer='' repeated=''
}

# Checks every file of the kubeconfig list $1. kubectl skips a missing file silently.
check_kubeconfig() {
  local rest="$1:" entry
  while [ -n "$rest" ]; do
    entry="${rest%%:*}"
    rest="${rest#*:}"
    if [ -n "$entry" ] && { [ ! -f "$entry" ] || [ ! -r "$entry" ]; }; then
      printf 'KUBECONFIG: %s is not a readable file.' "$entry"
      return 1
    fi
  done
}

# Expands a leading ~/ in each entry of the typed list $1.
expand_home() {
  local rest="$1:" entry out='' separator=''
  while [ -n "$rest" ]; do
    entry="${rest%%:*}"
    rest="${rest#*:}"
    # shellcheck disable=SC2088 # The tilde is typed text, matched literally.
    case "$entry" in
      '~/'*) entry="$HOME/${entry#??}" ;;
    esac
    out="$out$separator$entry"
    separator=':'
  done
  printf '%s' "$out"
}

# Asks for the kubeconfig. An empty answer leaves KUBECONFIG unset.
ask_kubeconfig() {
  ask 'Kubeconfig path [kubectl default]: '
  if [ -n "$answer" ]; then
    KUBECONFIG="$(expand_home "$answer")"
    kubeconfig_source=entered
  else
    unset KUBECONFIG
    kubeconfig_source=default
  fi
}

# kubectl, pinned to the context that was read at the start.
kube() {
  if [ -n "$context" ]; then
    kubectl --context "$context" "$@"
  else
    kubectl "$@"
  fi
}

# Stops if any of the Secrets exists.
check_existing() {
  local found
  found="$(kube get secret "${names[@]}" --namespace "$NAMESPACE" --ignore-not-found -o name)" ||
    fail "Could not check the Secrets in namespace $NAMESPACE."
  [ -n "$found" ] || return 0
  found="${found//secret\//}"
  reported=true
  {
    printf '%sThese Secrets already exist in namespace %s:%s\n' "$red" "$NAMESPACE" "$red_end"
    printf '%s of %s\n' "$(printf '%s\n' "$found" | grep -c .)" "$total"
    printf '%s\n' "$found" | sed 's/^/  /'
    printf 'Nothing was changed.\n'
    printf 'To start again, delete these Secrets first.\n'
    printf '%s\n' "$delete_warning"
  } >&2
  exit 1
}

printf '%sLiquio: create Secrets for external infrastructure%s\n' "$bold" "$bold_end"

step 1 'Check the tools'
for tool in kubectl jq openssl base64; do
  command -v "$tool" >/dev/null 2>&1 || fail "$tool is not installed."
  if [ "$tool" = jq ]; then
    jq -n --rawfile empty /dev/null true >/dev/null 2>&1 || fail 'jq 1.6 or newer is needed.'
    say "jq       found ($(jq --version))"
  else
    say "$(printf '%-8s found' "$tool")"
  fi
done
work="$(mktemp -d)"

step 2 'Check the cluster'
kubeconfig_source='from environment'
if [ -z "${KUBECONFIG:-}" ]; then
  kubeconfig_source=default
  [ "$interactive" = false ] || ask_kubeconfig
fi
while [ -n "${KUBECONFIG:-}" ]; do
  if problem="$(check_kubeconfig "$KUBECONFIG")"; then
    export KUBECONFIG
    break
  fi
  [ "$interactive" = true ] || fail "$problem"
  printf '      %s\n' "$problem" >&2
  ask_kubeconfig
done

context_source='from environment'
context="${KUBE_CONTEXT:-}"
if [ -z "$context" ]; then
  context_source=default
  context="$(kubectl config current-context 2>/dev/null)" || context=''
fi
server="$(kube config view --minify -o 'jsonpath={.clusters[0].cluster.server}' 2>/dev/null)" || server=''
say "Kubeconfig: ${KUBECONFIG:-default}"
say "Context:    ${context:-none (kubectl defaults)}"
say "Server:     ${server:-unknown}"

setting RELEASE liquio 'Release name'
setting NAMESPACE liquio 'Namespace'

if found="$(kube get namespace "$NAMESPACE" --ignore-not-found -o name 2>"$work/kubectl.log")"; then
  [ -n "$found" ] || fail "Namespace $NAMESPACE does not exist in context ${context:-none (kubectl defaults)}.
Create it first, then run the script again:
  $(cluster_command create namespace "$NAMESPACE")"
  say "Namespace:  $NAMESPACE (exists)"
elif grep -qi 'forbidden' "$work/kubectl.log"; then
  say "Namespace:  $NAMESPACE (not checked: reading namespaces is forbidden)"
else
  cat "$work/kubectl.log" >&2
  fail "Could not check namespace $NAMESPACE."
fi

# can-i exits with 1 when the answer is no.
allowed="$(kube auth can-i create secrets --namespace "$NAMESPACE" 2>"$work/kubectl.log")" || true
case "$allowed" in
  yes*) say 'Permission to create Secrets: yes' ;;
  no*) fail "You may not create Secrets in namespace $NAMESPACE." ;;
  *)
    cat "$work/kubectl.log" >&2
    fail "Could not check the permission to create Secrets in namespace $NAMESPACE."
    ;;
esac

# The same resource name prefix as the chart uses.
case "$RELEASE" in
  *liquio*) fullname="$RELEASE" ;;
  *) fullname="$RELEASE-liquio" ;;
esac
fullname="${fullname:0:63}"
fullname="${fullname%-}"

names=()
for entry in "${secrets[@]}"; do
  names+=("$fullname-${entry%%|*}")
done
check_existing
say 'Existing Liquio Secrets: none'

step 3 'Collect the settings'
if [ "$interactive" = false ]; then
  missing=()
  for name in RABBITMQ_HOST POSTGRES_PASSWORD RABBITMQ_PASSWORD; do
    [ -n "${!name:-}" ] || missing+=("$name")
  done
  [ "${#missing[@]}" -eq 0 ] || fail "Set and export: ${missing[*]}"
fi
setting RABBITMQ_HOST '' 'RabbitMQ host'
setting RABBITMQ_PORT "$default_port" 'RabbitMQ port'
setting RABBITMQ_USER liquio 'RabbitMQ user'
password POSTGRES_PASSWORD 'PostgreSQL password'
password RABBITMQ_PASSWORD 'RabbitMQ password'

printf '\n'
say 'Summary'
say "Kubeconfig:      ${KUBECONFIG:-default} ($kubeconfig_source)"
say "Context:         ${context:-none (kubectl defaults)} ($context_source)"
say "Server:          ${server:-unknown}"
# shellcheck disable=SC2154 # setting() assigns the *_source variables.
{
  say "Namespace:       $NAMESPACE ($NAMESPACE_source)"
  say "Release:         $RELEASE ($RELEASE_source)"
  say "Name prefix:     $fullname"
  say "RabbitMQ scheme: $RABBITMQ_SCHEME ($scheme_source)"
  say "RabbitMQ host:   $RABBITMQ_HOST ($RABBITMQ_HOST_source)"
  say "RabbitMQ port:   $RABBITMQ_PORT ($RABBITMQ_PORT_source)"
  say "RabbitMQ user:   $RABBITMQ_USER ($RABBITMQ_USER_source)"
}
say 'Passwords: set (hidden)'
if [ "$interactive" = true ]; then
  ask "Create $total Secrets in namespace $NAMESPACE, context ${context:-none (kubectl defaults)}? [y/N] "
  case "$answer" in
    y | yes) ;;
    *) fail 'You did not confirm.' ;;
  esac
fi

step 4 'Generate passwords, tokens and keys'
# Only this subshell exports secrets. kubectl runs outside it.
(
export POSTGRES_PASSWORD RABBITMQ_USER RABBITMQ_PASSWORD RABBITMQ_HOST RABBITMQ_PORT

# Writes one Secret value. $1 is <secret suffix>/<key>, $2 is a jq filter that reads env.
json() {
  mkdir -p "$work/secrets/${1%/*}"
  jq -cn "$2" >"$work/secrets/$1"
}

# Writes one plain Secret value. $1 is <secret suffix>/<key>, $2 is the value.
plain() {
  mkdir -p "$work/secrets/${1%/*}"
  printf '%s' "$2" >"$work/secrets/$1"
}

random_base64() {
  openssl rand -base64 "$1" | tr -d '\n'
}

random_hex() {
  openssl rand -hex 32
}

random_alnum() {
  openssl rand -base64 "$1" | tr -dc 'A-Za-z0-9'
}

# Values are assigned first and exported after, so that a failed command stops the script.

# "Basic base64(user:password)". printf is part of bash, so nothing shows in a process list.
basic() {
  local encoded
  encoded="$(printf '%s:%s' "$1" "$2" | base64 | tr -d '\n')" || return
  printf 'Basic %s' "$encoded"
}

sha256() {
  local out
  out="$(printf '%s' "$1" | openssl dgst -sha256)" || return
  printf '%s' "${out##* }"
}

printf '      Tokens shared by the services: '

# Shared values.
OAUTH_SECRET="$(random_base64 32)"
PORTAL_CLIENT_SECRET="$(random_hex)"
JWT_SECRET="$(random_base64 32)"
DOWNLOAD_TOKEN_SECRET="$(random_base64 32)"
REGISTER_KEY="$(random_base64 32)"
register_password="$(random_base64 32)"
REGISTER_TOKEN="$(basic register "$register_password")"
reader_password="$(random_base64 32)"
READER_TOKEN="$(basic external-reader "$reader_password")"
READER_ENTRY="external-reader:$reader_password"
pdf_password="$(random_base64 32)"
PDF_GENERATOR_TOKEN="$(basic pdf-generator "$pdf_password")"
persist_link_pdf_password="$(random_base64 32)"
PERSIST_LINK_PDF_GENERATOR_TOKEN="$(basic persist-link-pdf "$persist_link_pdf_password")"
filestorage_password="$(random_base64 32)"
FILESTORAGE_TOKEN="$(basic filestorage "$filestorage_password")"
task_basic_password="$(random_alnum 48)"
TASK_BASIC_TOKEN="$(basic admin-api "$task_basic_password")"
event_task_password="$(random_alnum 48)"
EVENT_TASK_TOKEN="$(basic event "$event_task_password")"
persist_link_password="$(random_base64 32)"
PERSIST_LINK_TOKEN="$(basic persist-link "$persist_link_password")"
export OAUTH_SECRET PORTAL_CLIENT_SECRET JWT_SECRET DOWNLOAD_TOKEN_SECRET REGISTER_KEY REGISTER_TOKEN READER_TOKEN READER_ENTRY
export PDF_GENERATOR_TOKEN PERSIST_LINK_PDF_GENERATOR_TOKEN FILESTORAGE_TOKEN TASK_BASIC_TOKEN EVENT_TASK_TOKEN PERSIST_LINK_TOKEN

# id-api clients: id-api keeps the hash, the caller keeps the token.
task_secret="$(random_hex)"
cabinet_secret="$(random_hex)"
event_secret="$(random_hex)"
notification_secret="$(random_hex)"
admin_secret="$(random_hex)"
ID_CLIENT_TASK_TOKEN="$(basic task "$task_secret")"
ID_CLIENT_CABINET_API_TOKEN="$(basic cabinet-api "$cabinet_secret")"
ID_CLIENT_EVENT_TOKEN="$(basic event "$event_secret")"
ID_CLIENT_NOTIFICATION_TOKEN="$(basic notification "$notification_secret")"
ID_CLIENT_ADMIN_API_TOKEN="$(basic admin-api "$admin_secret")"
ID_CLIENT_TASK_HASH="$(sha256 "$task_secret")"
ID_CLIENT_CABINET_API_HASH="$(sha256 "$cabinet_secret")"
ID_CLIENT_EVENT_HASH="$(sha256 "$event_secret")"
ID_CLIENT_NOTIFICATION_HASH="$(sha256 "$notification_secret")"
ID_CLIENT_ADMIN_API_HASH="$(sha256 "$admin_secret")"
export ID_CLIENT_TASK_TOKEN ID_CLIENT_CABINET_API_TOKEN ID_CLIENT_EVENT_TOKEN ID_CLIENT_NOTIFICATION_TOKEN ID_CLIENT_ADMIN_API_TOKEN
export ID_CLIENT_TASK_HASH ID_CLIENT_CABINET_API_HASH ID_CLIENT_EVENT_HASH ID_CLIENT_NOTIFICATION_HASH ID_CLIENT_ADMIN_API_HASH

NOTIFY_LOGIN="notification"
NOTIFY_PASSWORD="$(random_base64 32)"
NOTIFY_TOKEN="$(basic "$NOTIFY_LOGIN" "$NOTIFY_PASSWORD")"
NOTIFY_ADMIN_PASSWORD="$(random_alnum 48)"
MONITORING_MANAGER_TOKEN="$(random_hex)"
MONITORING_GATEWAY_TOKEN="$(random_hex)"
MONITORING_EVENT_TOKEN="$(random_hex)"
export NOTIFY_LOGIN NOTIFY_PASSWORD NOTIFY_TOKEN NOTIFY_ADMIN_PASSWORD
export MONITORING_MANAGER_TOKEN MONITORING_GATEWAY_TOKEN MONITORING_EVENT_TOKEN

secretkey="$(random_alnum 48)"
export PERSIST_LINK_SECRETKEY="${secretkey:0:32}"
cryptiv="$(random_alnum 24)"
export PERSIST_LINK_CRYPTIV="${cryptiv:0:16}"

export PDF_URL="http://$fullname-pdf-generator:80/pdf"

rabbitmq_user="$(jq -rn 'env.RABBITMQ_USER | @uri')"
rabbitmq_password="$(jq -rn 'env.RABBITMQ_PASSWORD | @uri')"
export RABBITMQ_CONNECTION="$RABBITMQ_SCHEME://$rabbitmq_user:$rabbitmq_password@$RABBITMQ_HOST:$RABBITMQ_PORT/"

printf 'done\n'

# infra-secrets
plain infra-secrets/postgresql-password "$POSTGRES_PASSWORD"
plain infra-secrets/rabbitmq-password "$RABBITMQ_PASSWORD"

# ca-certs: the authority that signs the users' keys.
printf '      Certificate authority for key files: '
mkdir -p "$work/secrets/ca-certs"
openssl req -x509 -nodes -days 3650 -newkey rsa:2048 \
  -keyout "$work/secrets/ca-certs/ca.key" \
  -out "$work/secrets/ca-certs/ca.crt" \
  -subj "/C=UA/L=Kyiv/O=Liquio/OU=Development/CN=Liquio" 2>"$work/openssl.log" || {
  printf '\n'
  cat "$work/openssl.log" >&2
  fail "openssl could not create the CA certificate."
}

mkdir -p "$work/secrets/sign-tool-secret-config"
jq -cn --rawfile ca "$work/secrets/ca-certs/ca.crt" '{caCerts: [$ca]}' \
  >"$work/secrets/sign-tool-secret-config/x509.json"
printf 'done (valid for 10 years)\n'
printf '      Files for %s Secrets: ' "$total"

# admin-api
s=admin-api-secret-config
json $s/db.json '{password: env.POSTGRES_PASSWORD}'
json $s/message_queue.json '{amqpConnection: env.RABBITMQ_CONNECTION}'
json $s/auth.json '{basicAuthToken: env.ID_CLIENT_ADMIN_API_TOKEN, clientSecret: env.PORTAL_CLIENT_SECRET, jwtSecret: env.JWT_SECRET}'
json $s/filestorage.json '{token: env.FILESTORAGE_TOKEN}'
json $s/register.json '{token: env.REGISTER_TOKEN}'
json $s/server.json '{crypto: {iv: env.OAUTH_SECRET, password: env.JWT_SECRET}, token: env.OAUTH_SECRET}'
json $s/elastic.json '{headers: {Authorization: ("Basic " + env.OAUTH_SECRET)}}'
json $s/notifier.json '{user: env.NOTIFY_LOGIN, password: env.NOTIFY_PASSWORD}'
json $s/system_notifier.json '{email: {user: env.NOTIFY_LOGIN, password: env.NOTIFY_PASSWORD}}'
json $s/sign.json '{token: env.OAUTH_SECRET}'
json $s/task.json '{token: env.TASK_BASIC_TOKEN}'

# cabinet-api
s=cabinet-api-secret-config
json $s/db.json '{password: env.POSTGRES_PASSWORD}'
json $s/auth.json '{LiquioId: {clientSecret: env.PORTAL_CLIENT_SECRET, basicAuthToken: env.ID_CLIENT_CABINET_API_TOKEN}, jwtSecret: env.JWT_SECRET}'

# id
json id-secret-config/config.json '{production: {db: {password: env.POSTGRES_PASSWORD}, session: {secret_key: [env.OAUTH_SECRET]}, jwt: {secret: env.JWT_SECRET}, oauth: {secret_key: [env.OAUTH_SECRET], defaults: {client_secret: env.PORTAL_CLIENT_SECRET}}, notify: {authorization: env.NOTIFY_TOKEN}, basic_auth: {clients: [
  {name: "task", secret_hash: env.ID_CLIENT_TASK_HASH, scopes: ["user:read", "user:write"]},
  {name: "cabinet-api", secret_hash: env.ID_CLIENT_CABINET_API_HASH, scopes: ["totp"]},
  {name: "event", secret_hash: env.ID_CLIENT_EVENT_HASH, scopes: ["user:read", "user:write"]},
  {name: "notification", secret_hash: env.ID_CLIENT_NOTIFICATION_HASH, scopes: ["user:read"]},
  {name: "admin-api", secret_hash: env.ID_CLIENT_ADMIN_API_HASH, scopes: ["user:read", "user:write", "user:admin", "password:set", "login_history", "login_history:all", "login_history:pii"]}
]}}}'

# event
s=event-secret-config
json $s/db.json '{password: env.POSTGRES_PASSWORD}'
json $s/user.json '{LiquioId: {basicAuthToken: env.ID_CLIENT_EVENT_TOKEN}}'
json $s/external_bpmn.json '{test: {token: env.EVENT_TASK_TOKEN}}'
json $s/message_queue.json '{amqpConnection: env.RABBITMQ_CONNECTION}'
json $s/filestorage.json '{token: env.FILESTORAGE_TOKEN}'
json $s/requester.json '{registers: {token: env.REGISTER_TOKEN}}'
json $s/notifier.json '{email: {user: env.NOTIFY_LOGIN, password: env.NOTIFY_PASSWORD}, sms: {user: env.NOTIFY_LOGIN, password: env.NOTIFY_PASSWORD}}'
json $s/system_notifier.json '{email: {user: env.NOTIFY_LOGIN, password: env.NOTIFY_PASSWORD}}'
json $s/server.json '{monitoring: {isEnabled: true, token: env.MONITORING_EVENT_TOKEN}}'
json $s/ping.json '{manager: {monitoringToken: env.MONITORING_MANAGER_TOKEN}}'
json $s/persist_link.json '{token: env.PERSIST_LINK_TOKEN}'

# external-reader
json external-reader-secret-config/auth.json '{basicAuthTokens: [env.READER_ENTRY]}'

# pdf-generator
json pdf-generator-secret-config/auth.json '{basicAuthTokens: [env.PDF_GENERATOR_TOKEN, env.PERSIST_LINK_PDF_GENERATOR_TOKEN]}'

# filestorage
s=filestorage-secret-config
json $s/db.json '{password: env.POSTGRES_PASSWORD}'
json $s/auth.json '{tokens: [env.FILESTORAGE_TOKEN]}'

# gateway
s=gateway-secret-config
json $s/db.json '{password: env.POSTGRES_PASSWORD}'
json $s/message_queue.json '{amqpConnection: env.RABBITMQ_CONNECTION}'
json $s/system_notifier.json '{email: {user: env.NOTIFY_LOGIN, password: env.NOTIFY_PASSWORD}}'
json $s/server.json '{monitoring: {isEnabled: true, token: env.MONITORING_GATEWAY_TOKEN}}'

# manager
s=manager-secret-config
json $s/db.json '{password: env.POSTGRES_PASSWORD}'
json $s/message_queue.json '{amqpConnection: env.RABBITMQ_CONNECTION}'
json $s/system_notifier.json '{email: {user: env.NOTIFY_LOGIN, password: env.NOTIFY_PASSWORD}}'
json $s/server.json '{monitoring: {isEnabled: true, token: env.MONITORING_MANAGER_TOKEN}}'

# monitoring-tokens
plain monitoring-tokens/manager "$MONITORING_MANAGER_TOKEN"
plain monitoring-tokens/gateway "$MONITORING_GATEWAY_TOKEN"
plain monitoring-tokens/event "$MONITORING_EVENT_TOKEN"

# notification
json notification-secret-config/config.json '{production: {password: env.POSTGRES_PASSWORD, db: {password: env.POSTGRES_PASSWORD}, authorization: {list: [{user: env.NOTIFY_LOGIN, password: env.NOTIFY_PASSWORD}]}, auth_server: {basicAuthToken: env.ID_CLIENT_NOTIFICATION_TOKEN}, adminConfig: {password: env.NOTIFY_ADMIN_PASSWORD}}}'

# register
s=register-secret-config
json $s/db.json '{password: env.POSTGRES_PASSWORD}'
json $s/encryption.json '{key: env.REGISTER_KEY}'
json $s/auth.json '{tokens: [env.REGISTER_TOKEN]}'

# task
s=task-secret-config
json $s/db.json '{password: env.POSTGRES_PASSWORD}'
json $s/message_queue.json '{amqpConnection: env.RABBITMQ_CONNECTION}'
json $s/auth.json '{LiquioId: {clientSecret: env.PORTAL_CLIENT_SECRET, basicAuthToken: env.ID_CLIENT_TASK_TOKEN}, jwtSecret: env.JWT_SECRET}'
json $s/register.json '{token: env.REGISTER_TOKEN}'
json $s/external_reader.json '{basicAuthToken: env.READER_TOKEN}'
json $s/filestorage.json '{token: env.FILESTORAGE_TOKEN}'
json $s/storage.json '{FileStorage: {token: env.FILESTORAGE_TOKEN}}'
json $s/pdf_generator.json '{url: env.PDF_URL, basicAuthToken: env.PDF_GENERATOR_TOKEN, requestTimeout: 120000}'
json $s/download_token.json '{jwtSecret: env.DOWNLOAD_TOKEN_SECRET}'
json $s/notifier.json '{user: env.NOTIFY_LOGIN, password: env.NOTIFY_PASSWORD}'
json $s/system_notifier.json '{email: {user: env.NOTIFY_LOGIN, password: env.NOTIFY_PASSWORD}}'
json $s/basic_auth.json '{tokens: [env.TASK_BASIC_TOKEN, env.EVENT_TASK_TOKEN]}'
json $s/ping.json '{manager: {monitoringToken: env.MONITORING_MANAGER_TOKEN}, gateway: {monitoringToken: env.MONITORING_GATEWAY_TOKEN}}'
json $s/persist_link.json '{token: env.PERSIST_LINK_TOKEN}'

# persist-link
s=persist-link-secret-config
json $s/db.json '{password: env.POSTGRES_PASSWORD}'
json $s/auth.json '{tokens: [env.PERSIST_LINK_TOKEN]}'
json $s/link_generator.json '{secretKey: env.PERSIST_LINK_SECRETKEY, cryptIv: env.PERSIST_LINK_CRYPTIV}'
json $s/pdf_generator.json '{url: env.PDF_URL, basicAuthToken: env.PERSIST_LINK_PDF_GENERATOR_TOKEN, requestTimeout: 120000}'
)

generated=("$work"/secrets/*)
[ "${#generated[@]}" -eq "$total" ] || fail 'The generated files differ from the list of Secrets.'
for entry in "${secrets[@]}"; do
  [ -d "$work/secrets/${entry%%|*}" ] || fail 'The generated files differ from the list of Secrets.'
done
printf 'done, in a private temporary directory\n'

step 5 'Create the Secrets'
check_existing
for entry in "${secrets[@]}"; do
  suffix="${entry%%|*}"
  files=()
  for file in "$work/secrets/$suffix"/*; do
    files+=("--from-file=${file##*/}=$file")
  done
  attempted=$((attempted + 1))
  kube create secret generic "$fullname-$suffix" --namespace "$NAMESPACE" "${files[@]}" >/dev/null ||
    fail "Could not create Secret $fullname-$suffix."
  created=$((created + 1))
  keys=keys
  [ "${#files[@]}" -ne 1 ] || keys=key
  printf '      [%2d/%d] Created Secret %s (%d %s) - %s\n' \
    "$created" "$total" "$fullname-$suffix" "${#files[@]}" "$keys" "${entry#*|}"
done

step 6 'Finish'
rm -rf "$work"
work=''
say 'Temporary files removed.'
say "Created $total Secrets in namespace $NAMESPACE."
say 'Next: back up the Secrets, then create external-values.yaml.'
