#!/bin/bash

# Keeps the image tags in compose.release.yaml equal to the component versions.
# Usage: ./scripts/sync-compose-tags.sh          rewrite the tags
#        ./scripts/sync-compose-tags.sh --check  fail when a tag is stale, a built service has no image
#                                                or a port is not limited to 127.0.0.1

set -euo pipefail

cd "$(dirname "${BASH_SOURCE[0]}")/.."
FILE=compose.release.yaml

case "${1:-}" in
  '') CHECK=false ;;
  --check) CHECK=true ;;
  *) echo "Usage: $0 [--check]" >&2; exit 1 ;;
esac

STATUS=0
for package in components/*/package.json; do
  component="$(basename "$(dirname "$package")")"
  version="$(jq -r .version "$package")"
  if [ "$CHECK" = false ]; then
    sed -i -E "s#(ghcr\.io/liquio/${component}:)[^[:space:]]+#\1${version}#" "$FILE"
    continue
  fi
  while read -r tag; do
    if [ "$tag" != "$version" ]; then
      echo "::error::${FILE}: ${component}:${tag} != package.json version ${version}"
      STATUS=1
    fi
  done < <(sed -nE "s#.*ghcr\.io/liquio/${component}:([^[:space:]]+).*#\1#p" "$FILE")
done

if [ "$CHECK" = true ]; then
  CONFIG="$(docker compose -f compose.yaml -f "$FILE" config --no-interpolate --format json)"
  BUILT="$(jq -r '.services | map_values(select(.build)) | keys[]' <<<"$CONFIG")"
  for service in $BUILT; do
    echo "::error::${FILE}: service ${service} has no release image"
    STATUS=1
  done
  OPEN="$(jq -r '.services
    | map_values(select([.ports[]? | if type == "string" then startswith("127.0.0.1:") else .host_ip == "127.0.0.1" end] | all | not))
    | keys[]' <<<"$CONFIG")"
  for service in $OPEN; do
    echo "::error::${FILE}: service ${service} publishes a port on every network interface"
    STATUS=1
  done
fi

exit "$STATUS"
