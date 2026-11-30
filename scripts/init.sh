#!/bin/sh

# Change directory to the script's location
cd "$(dirname "$0")/.."

# Make sure that jq is installed
if ! command -v jq >/dev/null 2>&1; then
  echo "jq is not installed. Please install jq to run this script."
  exit 1
fi

# Make sure that openssl is installed
if ! command -v openssl >/dev/null 2>&1; then
  echo "openssl is not installed. Please install openssl to run this script."
  exit 1
fi

# Read command line arguments
FORCE=0
for arg in "$@"; do
  case "$arg" in
    -f|--force)
      FORCE=1
      ;;
  esac
done

# Remove existing config directory if FORCE is set
if [ $FORCE -eq 1 ] && [ -d "./config" ]; then
  echo "Force option is set. Removing existing config directory."
  rm -rf ./config
  rm -f .env
fi

# Check if config directory already exists
if [ -d "./config" ]; then
  echo "Config directory already exists. Initialization cancelled. Use -f or --force to overwrite." >&2
  exit 1
fi

generate_secret() {
  local length="${1:-32}"
  openssl rand -base64 $length | tr -d '/+='
}

generate_fixed_alnum_secret() {
  local length="${1:-32}"
  local secret=""
  while [ "${#secret}" -lt "$length" ]; do
    secret="${secret}$(openssl rand -base64 "$length" | tr -dc 'A-Za-z0-9')"
  done
  printf '%s' "$secret" | cut -c1-"$length"
}

echo "==> Copy configuration templates"
cp -r ./config-templates ./config

# Every backend listens on this port inside its container; services reach each other at http://<service>:8080.
# The SVC_*_PORT values below are only the host ports Docker Compose publishes them on.
CONTAINER_PORT=8080

echo "==> Create .env file with service ports"
cat <<EOF > .env
# Host ports the services are published on (inside its container every service listens on 8080)
SVC_ID_PORT=8080
SVC_CABINET_FRONT_PORT=8081
SVC_ADMIN_FRONT_PORT=8082
SVC_ID_API_PORT=8100
SVC_CABINET_API_PORT=8101
SVC_ADMIN_API_PORT=8102
SVC_REGISTER_PORT=8103
SVC_EXTERNAL_READER_PORT=8104
SVC_FILESTORAGE_PORT=8105
SVC_PDF_GENERATOR_PORT=7007
SVC_SIGN_TOOL_PORT=3004
SVC_PERSIST_LINK_PORT=3346
EOF

echo "==> Append .env file with default database"
echo "" >> .env
cat <<EOF >> .env
# PostgreSQL database configuration
POSTGRES_DB=postgres
POSTGRES_NAME=postgres
POSTGRES_USER=postgres
POSTGRES_HOST=postgres
POSTGRES_PORT=5432
EOF

echo "==> Generate a random PostgreSQL password and append it to .env"
echo "POSTGRES_PASSWORD=$(generate_secret)" >> .env

echo "==> Append .env with RabbitMQ configuration"
echo "" >> .env
echo "# RabbitMQ configuration" >> .env
echo "RABBITMQ_HOST=rabbitmq" >> .env
echo "RABBITMQ_PORT=5672" >> .env
echo "RABBITMQ_DEFAULT_USER=guest" >> .env

echo "==> Generate a random RabbitMQ password and append it to .env"
echo "RABBITMQ_DEFAULT_PASS=$(generate_secret)" >> .env

# Import environment variables from .env file
export $(grep -v '^#' .env | xargs)

{
  echo "==> Insert database credentials into config files"

  file="config/admin-api/db.json"
  echo "$file"
  jq --arg db "bpmn" \
    --arg user "$POSTGRES_USER" \
    --arg pass "$POSTGRES_PASSWORD" \
    --arg host "$POSTGRES_HOST" \
    --arg port "$POSTGRES_PORT" \
    '.database = $db | .username = $user | .password = $pass | .host = $host | .port = ($port|tonumber)' \
    $file > $file.tmp && mv $file.tmp $file

  file="config/cabinet-api/db.json"
  echo "$file"
  jq --arg db "bpmn" \
    --arg user "$POSTGRES_USER" \
    --arg pass "$POSTGRES_PASSWORD" \
    --arg host "$POSTGRES_HOST" \
    --arg port "$POSTGRES_PORT" \
    '.database = $db | .username = $user | .password = $pass | .host = $host | .port = ($port|tonumber)' \
    $file > $file.tmp && mv $file.tmp $file

  file="config/event/db.json"
  echo "$file"
  jq --arg db "bpmn" \
    --arg user "$POSTGRES_USER" \
    --arg pass "$POSTGRES_PASSWORD" \
    --arg host "$POSTGRES_HOST" \
    --arg port "$POSTGRES_PORT" \
    '.database = $db | .username = $user | .password = $pass | .host = $host | .port = ($port|tonumber)' \
    $file > $file.tmp && mv $file.tmp $file

  file="config/gateway/db.json"
  echo "$file"
  jq --arg db "bpmn" \
    --arg user "$POSTGRES_USER" \
    --arg pass "$POSTGRES_PASSWORD" \
    --arg host "$POSTGRES_HOST" \
    --arg port "$POSTGRES_PORT" \
    '.database = $db | .username = $user | .password = $pass | .host = $host | .port = ($port|tonumber)' \
    $file > $file.tmp && mv $file.tmp $file

  file="config/id/config.json"
  echo "$file"
  jq --arg db "id" \
    --arg user "$POSTGRES_USER" \
    --arg pass "$POSTGRES_PASSWORD" \
    --arg host "$POSTGRES_HOST" \
    --arg port "$POSTGRES_PORT" \
    '.production.db.database = $db | .production.db.username = $user | .production.db.password = $pass | .production.db.host = $host | .production.db.port = ($port|tonumber)' \
    $file > $file.tmp && mv $file.tmp $file

  file="config/manager/db.json"
  echo "$file"
  jq --arg db "bpmn" \
    --arg user "$POSTGRES_USER" \
    --arg pass "$POSTGRES_PASSWORD" \
    --arg host "$POSTGRES_HOST" \
    --arg port "$POSTGRES_PORT" \
    '.database = $db | .username = $user | .password = $pass | .host = $host | .port = ($port|tonumber)' \
    $file > $file.tmp && mv $file.tmp $file

  file="config/notification/config.json"
  echo "$file"
  jq --arg db "notify" \
    --arg user "$POSTGRES_USER" \
    --arg pass "$POSTGRES_PASSWORD" \
    --arg host "$POSTGRES_HOST" \
    --arg port "$POSTGRES_PORT" \
    '.production.db.database = $db | .production.db.username = $user | .production.db.password = $pass | .production.db.host = $host | .production.db.port = ($port|tonumber)' \
    $file > $file.tmp && mv $file.tmp $file

  file="config/register/db.json"
  echo "$file"
  jq --arg db "register" \
    --arg user "$POSTGRES_USER" \
    --arg pass "$POSTGRES_PASSWORD" \
    --arg host "$POSTGRES_HOST" \
    --arg port "$POSTGRES_PORT" \
    '.database = $db | .username = $user | .password = $pass | .host = $host | .port = ($port|tonumber)' \
    $file > $file.tmp && mv $file.tmp $file

  file="config/task/db.json"
  echo "$file"
  jq --arg db "bpmn" \
    --arg user "$POSTGRES_USER" \
    --arg pass "$POSTGRES_PASSWORD" \
    --arg host "$POSTGRES_HOST" \
    --arg port "$POSTGRES_PORT" \
    '.database = $db | .username = $user | .password = $pass | .host = $host | .port = ($port|tonumber)' \
    $file > $file.tmp && mv $file.tmp $file

  file="config/filestorage/db.json"
  echo "$file"
  jq --arg db "filestorage" \
    --arg user "$POSTGRES_USER" \
    --arg pass "$POSTGRES_PASSWORD" \
    --arg host "$POSTGRES_HOST" \
    --arg port "$POSTGRES_PORT" \
    '.database = $db | .username = $user | .password = $pass | .host = $host | .port = ($port|tonumber)' \
    $file > $file.tmp && mv $file.tmp $file
}

{
  echo "==> Insert RabbitMQ credentials into config files"
  RABBITMQ_CONNECTION_STRING="amqp://${RABBITMQ_DEFAULT_USER}:${RABBITMQ_DEFAULT_PASS}@${RABBITMQ_HOST}:${RABBITMQ_PORT}/"

  file="config/admin-api/message_queue.json"
  echo "$file"
  jq --arg conn "$RABBITMQ_CONNECTION_STRING" \
    '.amqpConnection = $conn' \
    $file > $file.tmp && mv $file.tmp $file

  file="config/event/message_queue.json"
  echo "$file"
  jq --arg conn "$RABBITMQ_CONNECTION_STRING" \
    '.amqpConnection = $conn' \
    $file > $file.tmp && mv $file.tmp $file

  file="config/gateway/message_queue.json"
  echo "$file"
  jq --arg conn "$RABBITMQ_CONNECTION_STRING" \
    '.amqpConnection = $conn' \
    $file > $file.tmp && mv $file.tmp $file

  file="config/manager/message_queue.json"
  echo "$file"
  jq --arg conn "$RABBITMQ_CONNECTION_STRING" \
    '.amqpConnection = $conn' \
    $file > $file.tmp && mv $file.tmp $file

  file="config/task/message_queue.json"
  echo "$file"
  jq --arg conn "$RABBITMQ_CONNECTION_STRING" \
    '.amqpConnection = $conn' \
    $file > $file.tmp && mv $file.tmp $file

  file="config/id/config.json"
  echo "$file"
  jq --arg secret "$(generate_secret)" \
    '.production.session.secret_key = [$secret]' \
    $file > $file.tmp && mv $file.tmp $file
}

echo "==> Generate a random secret for OAuth in ID service"
OAUTH_SECRET=$(generate_secret)
file="config/id/config.json"
jq --arg secret "$OAUTH_SECRET" \
  '.production.oauth.secret_key = [$secret]' \
  $file > $file.tmp && mv $file.tmp $file

{
  # liquio-portal OAuth client secret: id-api verifies it at /oauth/token. Deliberately separate from
  # oauth.secret_key (OAUTH_SECRET), which id-api accepts as an all-scope Basic credential.
  echo "==> Generate the liquio-portal client secret for ID service, task, cabinet-api and admin-api"
  PORTAL_CLIENT_SECRET=$(generate_secret)

  file="config/id/config.json"
  echo "$file"
  jq --arg secret "$PORTAL_CLIENT_SECRET" '.production.oauth.defaults.client_secret = $secret' $file > $file.tmp && mv $file.tmp $file

  file="config/admin-api/auth.json"
  echo "$file"
  jq --arg secret "$PORTAL_CLIENT_SECRET" '.clientSecret = $secret' $file > $file.tmp && mv $file.tmp $file

  file="config/task/auth.json"
  echo "$file"
  jq --arg secret "$PORTAL_CLIENT_SECRET" '.LiquioId.clientSecret = $secret' $file > $file.tmp && mv $file.tmp $file

  file="config/cabinet-api/auth.json"
  echo "$file"
  jq --arg secret "$PORTAL_CLIENT_SECRET" '.LiquioId.clientSecret = $secret' $file > $file.tmp && mv $file.tmp $file
}

{
  echo "==> Insert OAuth secret into config files"

  file="config/admin-api/auth.json"
  echo "$file"
  jq --arg secret "$OAUTH_SECRET" \
    '.basicAuthToken = $secret' \
    $file > $file.tmp && mv $file.tmp $file

}

{
  echo "==> Generate named id-api clients (basic_auth.clients) for task, cabinet-api, event, notification and admin-api (notification token is written in its own block below)"
  id_client_hash() {
    printf '%s' "$1" | openssl dgst -sha256 | awk '{print $NF}'
  }
  id_client_token() {
    printf '%s:%s' "$1" "$2" | base64 | tr -d '\n'
  }
  TASK_ID_SECRET=$(generate_secret)
  CABINET_ID_SECRET=$(generate_secret)
  EVENT_ID_SECRET=$(generate_secret)
  NOTIFICATION_ID_SECRET=$(generate_secret)
  ADMIN_API_ID_SECRET=$(generate_secret)

  file="config/id/config.json"
  echo "$file"
  jq --arg task "$(id_client_hash "$TASK_ID_SECRET")" \
    --arg cabinet "$(id_client_hash "$CABINET_ID_SECRET")" \
    --arg event "$(id_client_hash "$EVENT_ID_SECRET")" \
    --arg notification "$(id_client_hash "$NOTIFICATION_ID_SECRET")" \
    --arg adminApi "$(id_client_hash "$ADMIN_API_ID_SECRET")" \
    '.production.basic_auth.clients = [
      {name: "task", secret_hash: $task, scopes: ["user:read", "user:write"]},
      {name: "cabinet-api", secret_hash: $cabinet, scopes: ["totp"]},
      {name: "event", secret_hash: $event, scopes: ["user:read", "user:write"]},
      {name: "notification", secret_hash: $notification, scopes: ["user:read"]},
      {name: "admin-api", secret_hash: $adminApi, scopes: ["user:read", "user:write", "user:admin", "password:set", "login_history", "login_history:all", "login_history:pii"]}
    ]' \
    $file > $file.tmp && mv $file.tmp $file

  file="config/admin-api/auth.json"
  echo "$file"
  jq --arg token "$(id_client_token admin-api "$ADMIN_API_ID_SECRET")" \
    '.basicAuthToken = $token' \
    $file > $file.tmp && mv $file.tmp $file

  file="config/task/auth.json"
  echo "$file"
  jq --arg token "$(id_client_token task "$TASK_ID_SECRET")" \
    '.LiquioId.basicAuthToken = $token' \
    $file > $file.tmp && mv $file.tmp $file

  file="config/cabinet-api/auth.json"
  echo "$file"
  jq --arg token "$(id_client_token cabinet-api "$CABINET_ID_SECRET")" \
    '.LiquioId.basicAuthToken = $token' \
    $file > $file.tmp && mv $file.tmp $file

  file="config/event/user.json"
  echo "$file"
  jq --arg token "$(id_client_token event "$EVENT_ID_SECRET")" \
    '.LiquioId.basicAuthToken = $token' \
    $file > $file.tmp && mv $file.tmp $file
}

echo "==> Generate a random secret for JWT in ID service"
JWT_SECRET=$(generate_secret)
file="config/id/config.json"
jq --arg secret "$JWT_SECRET" \
  '.production.jwt.secret = $secret' \
  $file > $file.tmp && mv $file.tmp $file

{
  echo "==> Insert JWT secret into config files"

  file="config/admin-api/auth.json"
  echo "$file"
  jq --arg secret "$JWT_SECRET" \
    '.jwtSecret = $secret' \
    $file > $file.tmp && mv $file.tmp $file

  file="config/cabinet-api/auth.json"
  echo "$file"
  jq --arg secret "$JWT_SECRET" \
    '.jwtSecret = $secret' \
    $file > $file.tmp && mv $file.tmp $file

  file="config/task/auth.json"
  echo "$file"
  jq --arg secret "$JWT_SECRET" \
    '.jwtSecret = $secret' \
    $file > $file.tmp && mv $file.tmp $file
}

{
  echo "==> Generate a dedicated random secret for Task download tokens"
  file="config/task/download_token.json"
  echo "$file"
  jq --arg secret "$(generate_secret 48)" \
    '.jwtSecret = $secret' \
    $file > $file.tmp && mv $file.tmp $file
}

echo "==> Generate an encryption key for Register service"
file="config/register/encryption.json"
jq --arg key "$(generate_secret)" \
  '.key = $key' \
  $file > $file.tmp && mv $file.tmp $file

{
  echo "==> Generate access tokens for Register service"
  token="Basic $(printf '%s:%s' "register" "$(generate_secret)" | base64 -w0)"

  file="config/register/auth.json"
  echo "$file"
  jq --arg token "$token" \
    '.tokens = [$token]' \
    $file > $file.tmp && mv $file.tmp $file

  file="config/admin-api/register.json"
  echo "$file"
  jq --arg port "$CONTAINER_PORT" \
    --arg server "http://register" \
    --arg token "$token" \
    '.port = $port | .server = $server | .token = $token' \
    $file > $file.tmp && mv $file.tmp $file

  file="config/task/register.json"
  echo "$file"
  jq --arg port "$CONTAINER_PORT" \
    --arg server "http://register" \
    --arg token "$token" \
    '.port = $port | .server = $server | .token = $token' \
    $file > $file.tmp && mv $file.tmp $file

  file="config/event/requester.json"
  echo "$file"
  jq --arg url "http://register:$CONTAINER_PORT" \
    --arg token "$token" \
    '.registers.url = $url | .registers.token = $token' \
    $file > $file.tmp && mv $file.tmp $file

}

{
  echo "==> Generate access tokens for External Reader service"
  login="external-reader"
  password=$(generate_secret)

  file="config/external-reader/auth.json"
  echo "$file"
  jq --arg login "$login" \
    --arg password "$password" \
    '.basicAuthTokens = [$login + ":" + $password]' \
    $file > $file.tmp && mv $file.tmp $file

  token="Basic $(echo -n "$login:$password" | base64 -w0)"
  file="config/task/external_reader.json"
  echo "$file"
  jq --arg token "$token" \
    --arg port "$CONTAINER_PORT" \
    --arg server "http://external-reader" \
    '.url = $server + ":" + $port | .basicAuthToken = $token' \
    $file > $file.tmp && mv $file.tmp $file
}

{
  echo "==> Generate monitoring tokens for Manager, Gateway and Event diagnostic routes"
  # /test/ping and /monitors/system need the header x-monitoring-token. Callers that ping them send the same token.
  manager_monitoring_token=$(generate_secret 32)
  gateway_monitoring_token=$(generate_secret 32)
  event_monitoring_token=$(generate_secret 32)

  for pair in "manager:$manager_monitoring_token" "gateway:$gateway_monitoring_token" "event:$event_monitoring_token"; do
    file="config/${pair%%:*}/server.json"
    echo "$file"
    jq --arg token "${pair#*:}" \
      '.monitoring.isEnabled = true | .monitoring.token = $token' \
      $file > $file.tmp && mv $file.tmp $file
  done

  file="config/event/ping.json"
  echo "$file"
  jq --arg token "$manager_monitoring_token" \
    '.manager.monitoringToken = $token' \
    $file > $file.tmp && mv $file.tmp $file

  file="config/task/ping.json"
  echo "$file"
  jq --arg manager "$manager_monitoring_token" --arg gateway "$gateway_monitoring_token" \
    '.manager.monitoringToken = $manager | .gateway.monitoringToken = $gateway' \
    $file > $file.tmp && mv $file.tmp $file
}

{
  echo "==> Generate access token for Admin API to Task calls"
  login="admin-api"
  password=$(generate_secret 48)
  token="Basic $(printf '%s:%s' "$login" "$password" | base64 -w0)"

  # Event calls task as its own Basic user `event` (external_bpmn.test), so basic_auth.scopedRoutes can name it.
  event_token="Basic $(printf '%s:%s' "event" "$(generate_secret 48)" | base64 -w0)"

  file="config/task/basic_auth.json"
  echo "$file"
  jq --arg token "$token" --arg eventToken "$event_token" \
    '.tokens = [$token, $eventToken]' \
    $file > $file.tmp && mv $file.tmp $file

  file="config/event/external_bpmn.json"
  echo "$file"
  jq --arg token "$event_token" \
    '.test.token = $token' \
    $file > $file.tmp && mv $file.tmp $file

  file="config/admin-api/task.json"
  echo "$file"
  jq --arg token "$token" \
    '.token = $token' \
    $file > $file.tmp && mv $file.tmp $file
}

{
  echo "==> Configure PDF Generator service"
  login="pdf-generator"
  password=$(generate_secret)

  file="config/pdf-generator/auth.json"
  echo "$file"
  token="Basic $(echo -n "$login:$password" | base64 -w0)"
  plink_token="Basic $(echo -n "persist-link-pdf:$(generate_secret)" | base64 -w0)"
  jq --arg token "$token" --arg plink "$plink_token" \
    '.basicAuthTokens = [$token, $plink]' \
    $file > $file.tmp && mv $file.tmp $file

  file="config/task/pdf_generator.json"
  echo "$file"
  jq --arg token "$token" \
    --arg port "$CONTAINER_PORT" \
    --arg server "http://pdf-generator" \
    '.url = $server + ":" + $port + "/pdf" | .basicAuthToken = $token | .requestTimeout = 120000' \
    $file > $file.tmp && mv $file.tmp $file

  file="config/persist-link/pdf_generator.json"
  echo "$file"
  jq --arg token "$plink_token" \
    --arg port "$CONTAINER_PORT" \
    --arg server "http://pdf-generator" \
    '.url = $server + ":" + $port + "/pdf" | .basicAuthToken = $token | .requestTimeout = 120000' \
    $file > $file.tmp && mv $file.tmp $file
}

{
  echo "==> Generate access tokens for File Storage service"
  token="Basic $(echo -n "filestorage:$(generate_secret)" | base64 -w0)"

  file="config/filestorage/auth.json"
  echo "$file"
  jq --arg token "$token" \
    '.tokens = [$token]' \
    $file > $file.tmp && mv $file.tmp $file

  file="config/task/filestorage.json"
  echo "$file"
  jq --arg token "$token" \
    --arg port "$CONTAINER_PORT" \
    --arg server "http://filestorage" \
    '.apiHost = $server + ":" + $port | .token = $token' \
    $file > $file.tmp && mv $file.tmp $file

  file="config/task/storage.json"
  echo "$file"
  jq --arg token "$token" \
    --arg port "$CONTAINER_PORT" \
    --arg server "http://filestorage" \
    '.FileStorage.apiHost = $server + ":" + $port | .FileStorage.token = $token' \
    $file > $file.tmp && mv $file.tmp $file

  file="config/admin-api/filestorage.json"
  echo "$file"
  jq --arg token "$token" \
    --arg port "$CONTAINER_PORT" \
    --arg server "http://filestorage" \
    '.apiHost = $server + ":" + $port | .token = $token' \
    $file > $file.tmp && mv $file.tmp $file

  file="config/event/filestorage.json"
  echo "$file"
  jq --arg token "$token" \
    --arg port "$CONTAINER_PORT" \
    --arg server "http://filestorage" \
    '.apiHost = $server + ":" + $port | .token = $token' \
    $file > $file.tmp && mv $file.tmp $file
}

{
  echo "==> Generate access credentials for Notification service"
  server="http://notification"
  login="notification"
  password=$(generate_secret)
  token="Basic $(echo -n "$login:$password" | base64 -w0)"

  file="config/notification/config.json"
  echo "$file"
  jq --arg login "$login" \
    --arg password "$password" \
      --arg authToken "Basic $(id_client_token notification "$NOTIFICATION_ID_SECRET")" \
      --arg adminPassword "$(generate_secret)" \
      '.production.authorization.list = [{ user: $login, password: $password }] | .production.auth_server.basicAuthToken = $authToken | .production.adminConfig.password = $adminPassword' \
    $file > $file.tmp && mv $file.tmp $file

  file="config/admin-api/notifier.json"
  echo "$file"
  jq --arg login "$login" \
    --arg password "$password" \
    --arg server "$server" \
    --argjson port "$CONTAINER_PORT" \
    '.user = $login | .password = $password | .server = $server | .port = $port' \
    $file > $file.tmp && mv $file.tmp $file

  file="config/task/notifier.json"
  echo "$file"
  jq --arg login "$login" \
    --arg password "$password" \
    --argjson port "$CONTAINER_PORT" \
    '.user = $login | .password = $password | .port = $port' \
    $file > $file.tmp && mv $file.tmp $file

  file="config/event/notifier.json"
  echo "$file"
  jq --arg login "$login" \
    --arg password "$password" \
    --arg server "$server" \
    --argjson port "$CONTAINER_PORT" \
    '.email.user = $login | .email.password = $password | .email.server = $server | .email.port = $port | .sms.user = $login | .sms.password = $password | .sms.server = $server | .sms.port = $port' \
    $file > $file.tmp && mv $file.tmp $file

  file="config/event/system_notifier.json"
  echo "$file"
  jq --arg login "$login" \
    --arg password "$password" \
    --arg server "$server" \
    --argjson port "$CONTAINER_PORT" \
    '.email.user = $login | .email.password = $password | .email.server = $server | .email.port = $port' \
    $file > $file.tmp && mv $file.tmp $file

  file="config/gateway/system_notifier.json"
  echo "$file"
  jq --arg login "$login" \
    --arg password "$password" \
    --arg server "$server" \
    --argjson port "$CONTAINER_PORT" \
    '.email.user = $login | .email.password = $password | .email.server = $server | .email.port = $port' \
    $file > $file.tmp && mv $file.tmp $file

  file="config/manager/system_notifier.json"
  echo "$file"
  jq --arg login "$login" \
    --arg password "$password" \
    --arg server "$server" \
    --argjson port "$CONTAINER_PORT" \
    '.email.user = $login | .email.password = $password | .email.server = $server | .email.port = $port' \
    $file > $file.tmp && mv $file.tmp $file

  file="config/id/config.json"
  echo "$file"
  jq --arg token "$token" \
    '.production.notify.authorization = $token' \
    $file > $file.tmp && mv $file.tmp $file
}

{
  echo "==> Configure Persist-Link service"

  file="config/persist-link/db.json"
  echo "$file"
  jq --arg db "persist_link" \
    --arg user "$POSTGRES_USER" \
    --arg pass "$POSTGRES_PASSWORD" \
    --arg host "$POSTGRES_HOST" \
    --arg port "$POSTGRES_PORT" \
    '.database = $db | .username = $user | .password = $pass | .host = $host | .port = ($port|tonumber)' \
    $file > $file.tmp && mv $file.tmp $file

  login="persist-link"
  password=$(generate_secret)
  token="Basic $(echo -n "$login:$password" | base64 -w0)"

  file="config/persist-link/auth.json"
  echo "$file"
  jq --arg token "$token" \
    '.tokens = [$token]' \
    $file > $file.tmp && mv $file.tmp $file

  file="config/persist-link/link_generator.json"
  echo "$file"
  jq --arg secretKey "$(generate_fixed_alnum_secret 32)" \
    --arg cryptIv "$(generate_fixed_alnum_secret 16)" \
    '.secretKey = $secretKey | .cryptIv = $cryptIv' \
    $file > $file.tmp && mv $file.tmp $file
}

{
  echo "==> Update persist-link references in task and event services"

  file="config/task/persist_link.json"
  echo "$file"
  jq --arg token "$token" --argjson port "$CONTAINER_PORT" '.server = "http://persist-link" | .port = $port | .token = $token' \
    $file > $file.tmp && mv $file.tmp $file

  file="config/event/persist_link.json"
  echo "$file"
  jq --arg token "$token" --argjson port "$CONTAINER_PORT" '.server = "http://persist-link" | .port = $port | .token = $token' \
    $file > $file.tmp && mv $file.tmp $file
}

{
  echo "==> Generate CA certificate and private key"
  mkdir -p config/certificates
  openssl req -x509 -nodes -days 3650 -newkey rsa:2048 \
    -keyout config/certificates/ca.key \
    -out config/certificates/ca.crt \
    -subj "/C=UA/L=Kyiv/O=Liquio/OU=Development/CN=Liquio" \

  echo "==> Insert CA certificate into config files"
  file="config/sign-tool/x509.json"
  jq --arg ca "$(cat config/certificates/ca.crt)" \
    '.caCerts = [$ca]' \
    $file > $file.tmp && mv $file.tmp $file

  echo "==> Generate a pk12 for admin user"
  ./scripts/generate-user.sh --first-name "Admin" --last-name "Liquio" --serial-number "0000000001" --password "admin" --output "config/admin.p12"

  echo "==> Generate a pk12 for demo user"
  ./scripts/generate-user.sh --first-name "Demo" --last-name "Liquio" --serial-number "3123456789" --password "demo" --output "config/demo.p12"
}

{
  echo "==> Update ping.json with Docker service endpoints"
  file="config/task/ping.json"
  echo "$file"
  jq --arg port "$CONTAINER_PORT" \
    '.id.url = "http://id-api:" + $port + "/test/ping" |
     .eds.url = "http://sign-tool:" + $port + "/api/v1/test/ping" |
     .event.url = "http://event:" + $port + "/healthz" |
     .manager.url = "http://manager:" + $port + "/test/ping" |
     .gateway.url = "http://gateway:" + $port + "/test/ping" |
     .workflow.url = "http://manager:" + $port + "/test/ping" |
     .register.url = "http://register:" + $port + "/test/ping" |
     .filestorage.url = "http://filestorage:" + $port + "/test/ping" |
     .externalReader.url = "http://external-reader:" + $port + "/test/ping" |
     .notification.url = "http://notification:" + $port + "/test/ping" |
     .signTool.url = "http://sign-tool:" + $port + "/test/ping" |
     .front.url = "http://cabinet-front:" + $port + "/version.json" |
     .frontAdmin.url = "http://admin-front:" + $port + "/version.json"' \
    $file > $file.tmp && mv $file.tmp $file

  # Event pings Manager (the template points at https://manager.liquio.local).
  file="config/event/ping.json"
  echo "$file"
  jq --arg port "$CONTAINER_PORT" \
    '.manager.url = "http://manager:" + $port + "/test/ping"' \
    $file > $file.tmp && mv $file.tmp $file
}
