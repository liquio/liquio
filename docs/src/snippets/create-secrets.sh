#!/usr/bin/env bash
# Creates the Secrets that the Liquio chart expects when secrets.createSecrets is false.
# It only creates. If any of the Secrets exists, it changes nothing and exits.
# Secrets are passed to other programs through the environment, files and standard input only.
set -euo pipefail
umask 077

fail() {
  printf '%s\n' "$*" >&2
  exit 1
}

for tool in kubectl jq openssl base64; do
  command -v "$tool" >/dev/null 2>&1 || fail "$tool is not installed."
done

for name in POSTGRES_PASSWORD RABBITMQ_USER RABBITMQ_PASSWORD RABBITMQ_HOST RABBITMQ_PORT; do
  [ -n "${!name:-}" ] || fail "Set and export $name."
  export "${name?}"
done

export RELEASE="${RELEASE:-liquio}"
export NAMESPACE="${NAMESPACE:-liquio}"
export RABBITMQ_SCHEME="${RABBITMQ_SCHEME:-amqp}"
case "$RABBITMQ_SCHEME" in
  amqp | amqps) ;;
  *) fail "RABBITMQ_SCHEME must be amqp or amqps." ;;
esac

# The same resource name prefix as the chart uses.
case "$RELEASE" in
  *liquio*) fullname="$RELEASE" ;;
  *) fullname="$RELEASE-liquio" ;;
esac
fullname="${fullname:0:63}"
fullname="${fullname%-}"

work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT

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

# Shared values.
OAUTH_SECRET="$(random_base64 32)"
PORTAL_CLIENT_SECRET="$(random_hex)"
JWT_SECRET="$(random_base64 32)"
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
export OAUTH_SECRET PORTAL_CLIENT_SECRET JWT_SECRET REGISTER_KEY REGISTER_TOKEN READER_TOKEN READER_ENTRY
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

# infra-secrets
plain infra-secrets/postgresql-password "$POSTGRES_PASSWORD"
plain infra-secrets/rabbitmq-password "$RABBITMQ_PASSWORD"

# ca-certs: the authority that signs the users' keys.
mkdir -p "$work/secrets/ca-certs"
openssl req -x509 -nodes -days 3650 -newkey rsa:2048 \
  -keyout "$work/secrets/ca-certs/ca.key" \
  -out "$work/secrets/ca-certs/ca.crt" \
  -subj "/C=UA/L=Kyiv/O=Liquio/OU=Development/CN=Liquio" 2>"$work/openssl.log" ||
  fail "openssl could not create the CA certificate."

mkdir -p "$work/secrets/sign-tool-secret-config"
jq -cn --rawfile ca "$work/secrets/ca-certs/ca.crt" '{caCerts: [$ca]}' \
  >"$work/secrets/sign-tool-secret-config/x509.json"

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
json $s/download_token.json '{jwtSecret: env.JWT_SECRET}'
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

# All files are written. Check the cluster before the first change.
suffixes=("$work"/secrets/*)
suffixes=("${suffixes[@]##*/}")
names=("${suffixes[@]/#/$fullname-}")

existing="$(kubectl get secret "${names[@]}" --namespace "$NAMESPACE" --ignore-not-found -o name)" ||
  fail "Could not check the Secrets in namespace $NAMESPACE. Nothing was changed."
if [ -n "$existing" ]; then
  fail "These Secrets already exist in namespace $NAMESPACE:
$existing
Nothing was changed."
fi

for suffix in "${suffixes[@]}"; do
  files=()
  for file in "$work/secrets/$suffix"/*; do
    files+=("--from-file=${file##*/}=$file")
  done
  kubectl create secret generic "$fullname-$suffix" --namespace "$NAMESPACE" "${files[@]}" >/dev/null
  printf 'Created Secret %s\n' "$fullname-$suffix"
done
