#!/bin/sh

set -eu

repository_directory=$(CDPATH= cd -- "$(dirname "$0")/.." && pwd)
smoke_id=$$
image_prefix="makerspace-core-production-smoke-$smoke_id"
image_version=0.0.0
backend_image="$image_prefix-backend:$image_version"
frontend_image="$image_prefix-frontend:$image_version"
temporary_directory=$(mktemp -d "${TMPDIR:-/tmp}/makerspace-core-production-smoke.XXXXXX")
deployment_directory="$temporary_directory/deployment"

export COMPOSE_PROJECT_NAME="makerspace-core-production-smoke-$smoke_id"
export MAKERSPACE_IMAGE_PREFIX="$image_prefix"
export PUBLIC_BASE_URL=https://makerspace.example.test
export FRONTEND_BIND_ADDRESS=127.0.0.1
export FRONTEND_PORT=0
export POSTGRES_DB=makerspace
export POSTGRES_USER=makerspace
export POSTGRES_PASSWORD=production-smoke-password
export OTEL_SDK_DISABLED=true
# Deterministic fixtures for this disposable stack, never deployment secrets.
export AUTH_CHALLENGE_HMAC_KEY=$(printf '%032d' 1 | base64 | tr -d '\n')
export PIN_PEPPER=$(printf '%032d' 2 | base64 | tr -d '\n')
export APP_ENCRYPTION_KEYS=$(printf '%032d' 3 | base64 | tr -d '\n')

compose() {
    (cd "$deployment_directory" && docker compose "$@")
}

cleanup() {
    status=$?
    trap - EXIT INT TERM
    if [ -f "$deployment_directory/compose.yaml" ]; then
        if [ "$status" -ne 0 ]; then
            compose logs --no-color || true
        fi
        compose down --volumes --remove-orphans >/dev/null 2>&1 || true
    fi
    docker image rm "$backend_image" "$frontend_image" >/dev/null 2>&1 || true
    rm -rf "$temporary_directory"
    exit "$status"
}

wait_for_url() {
    url=$1
    attempts=0
    until curl --fail --silent --show-error --output /dev/null "$url"; do
        attempts=$((attempts + 1))
        if [ "$attempts" -ge 30 ]; then
            return 1
        fi
        sleep 1
    done
}

trap cleanup EXIT INT TERM

cd "$repository_directory"

docker build --target final --tag "$backend_image" --file backend/Dockerfile .
docker build --target final --tag "$frontend_image" --file frontend/Dockerfile .

archive_path=$(./scripts/package-production-compose.sh "$image_version" "$temporary_directory")
archive_entries=$(tar -tzf "$archive_path" | sort)
expected_entries=$(printf '%s\n' .env.example compose.yaml)
test "$archive_entries" = "$expected_entries"

mkdir "$deployment_directory"
tar -xzf "$archive_path" -C "$deployment_directory"
test "$(grep -c ":$image_version" "$deployment_directory/compose.yaml")" = 2
test -z "$(grep -F '__MAKERSPACE_VERSION__' "$deployment_directory/compose.yaml" || true)"

compose config --quiet
services=$(compose config --services)
test "$(printf '%s\n' "$services" | wc -l | tr -d ' ')" = 3
printf '%s\n' "$services" | grep -Fx db >/dev/null
printf '%s\n' "$services" | grep -Fx backend >/dev/null
printf '%s\n' "$services" | grep -Fx frontend >/dev/null

# This is the complete production startup command documented for operators.
compose up -d

running_services=$(compose ps --status running --services)
test "$(printf '%s\n' "$running_services" | wc -l | tr -d ' ')" = 3
printf '%s\n' "$running_services" | grep -Fx db >/dev/null
printf '%s\n' "$running_services" | grep -Fx backend >/dev/null
printf '%s\n' "$running_services" | grep -Fx frontend >/dev/null

db_container=$(compose ps --quiet db)
backend_container=$(compose ps --quiet backend)
frontend_container=$(compose ps --quiet frontend)
db_binding=$(docker inspect --format '{{with index .NetworkSettings.Ports "5432/tcp"}}{{(index . 0).HostIp}}:{{(index . 0).HostPort}}{{end}}' "$db_container")
backend_binding=$(docker inspect --format '{{with index .NetworkSettings.Ports "8080/tcp"}}{{(index . 0).HostIp}}:{{(index . 0).HostPort}}{{end}}' "$backend_container")
frontend_binding=$(docker inspect --format '{{with index .NetworkSettings.Ports "8080/tcp"}}{{(index . 0).HostIp}}:{{(index . 0).HostPort}}{{end}}' "$frontend_container")
test -z "$db_binding"
test -z "$backend_binding"
case "$frontend_binding" in
    127.0.0.1:*) ;;
    *)
        printf 'unexpected frontend binding: %s\n' "$frontend_binding" >&2
        exit 1
        ;;
esac

frontend_url="http://$frontend_binding"
wait_for_url "$frontend_url/"

index_headers=$(curl --fail --silent --show-error --dump-header - --output /dev/null "$frontend_url/")
printf '%s\n' "$index_headers" | grep -i '^Cache-Control: no-cache' >/dev/null

index_html=$(curl --fail --silent --show-error "$frontend_url/")
# The preview of shared links: nginx fills in the area of the path and a full address, and the picture exists.
event_html=$(curl --fail --silent --show-error "$frontend_url/events/00000000-0000-0000-0000-000000000000?token=x")
printf '%s\n' "$event_html" | grep -F 'property="og:title" content="Events | HTU Graz Makerspace"' >/dev/null
printf '%s\n' "$event_html" | grep -E 'property="og:image" content="https?://[^/"]+/brand/link-previews/events\.png"' >/dev/null
printf '%s\n' "$index_html" | grep -E 'property="og:image" content="https?://[^/"]+/brand/link-previews/app\.png"' >/dev/null
for preview in $(sed -n 's/^    ~.* \(.*\);$/\1/p' frontend/nginx/default.conf | grep -x '[a-z-]*'); do
    curl --fail --silent --show-error --output /dev/null --write-out '%{content_type}' "$frontend_url/brand/link-previews/$preview.png" | grep -Fx image/png >/dev/null
done
asset_path=$(printf '%s\n' "$index_html" | grep -Eo '/assets/[^" ]+\.(js|css)' | head -n 1)
test -n "$asset_path"
asset_headers=$(curl --fail --silent --show-error --header 'Accept-Encoding: gzip' --dump-header - --output /dev/null "$frontend_url$asset_path")
printf '%s\n' "$asset_headers" | grep -i '^Cache-Control: public, max-age=31536000, immutable' >/dev/null
printf '%s\n' "$asset_headers" | grep -i '^Content-Encoding: gzip' >/dev/null

missing_asset_status=$(curl --silent --show-error --output /dev/null --write-out '%{http_code}' "$frontend_url/assets/production-smoke-missing.js")
test "$missing_asset_status" = 404

ready_response=$(curl --fail --silent --show-error "$frontend_url/api/v1/health/ready")
test "$ready_response" = '{"status":"ok"}'

# A legitimate upload envelope larger than nginx's 1 MiB default must reach
# the API, where anonymous requests are rejected by authentication.
dd if=/dev/zero of="$temporary_directory/upload-body" bs=1048576 count=2 2>/dev/null
upload_status=$(curl --silent --show-error --output "$temporary_directory/upload-response" --write-out '%{http_code}' \
    --header "Origin: $PUBLIC_BASE_URL" --header 'Content-Type: application/pdf' \
    --header 'X-Human-Revision: smoke-test' --header 'X-File-Name: smoke.pdf' \
    --data-binary "@$temporary_directory/upload-body" "$frontend_url/api/v1/laborordnung/versions")
test "$upload_status" = 401

# The runtime account must be able to write the persistent private-file volume.
compose exec -T backend sh -c 'test "$(id -u)" != 0 && touch /var/lib/makerspace/files/.smoke-write && rm /var/lib/makerspace/files/.smoke-write'

# Starting the already-migrated deployment again must remain safe.
compose up -d
test "$(compose ps --status running --services | wc -l | tr -d ' ')" = 3

# NGINX resolves the Compose service name dynamically, so replacing the API
# container must not require replacing or restarting the frontend container.
compose up --detach --wait --no-deps --force-recreate backend
wait_for_url "$frontend_url/api/v1/health/ready"

compose down --volumes --remove-orphans

# A failed migration must prevent the API and frontend from starting.
export COMPOSE_PROJECT_NAME="makerspace-core-production-smoke-failure-$smoke_id"
cat >"$deployment_directory/compose.override.yaml" <<'YAML'
services:
  backend:
    # Without restarts the container settles as exited instead of looking "running"
    # during each one-minute wait for the database.
    restart: "no"
    environment:
      GOOSE_DBSTRING: postgres://makerspace@127.0.0.1:1/makerspace?sslmode=disable&connect_timeout=1
YAML

if compose up -d; then
    printf 'deployment unexpectedly started after a failed migration\n' >&2
    exit 1
fi

failed_backend_container=$(compose ps --all --quiet backend)
# The entrypoint first waits up to a minute for an unreachable database, so wait
# for a settled failed state instead of sampling it once.
failed_backend_state=
attempt=0
while [ "$attempt" -lt 120 ]; do
    failed_backend_state=$(docker inspect --format '{{.State.Status}} {{.State.ExitCode}}' "$failed_backend_container")
    case "$failed_backend_state" in
        "exited "[1-9]*|"restarting "[1-9]*) break ;;
    esac
    attempt=$((attempt + 1))
    sleep 1
done
case "$failed_backend_state" in
    "exited "[1-9]*|"restarting "[1-9]*) ;;
    *) printf 'backend did not stay failed after a failed migration: %s\n' "$failed_backend_state" >&2; exit 1 ;;
esac
test -z "$(compose ps --quiet frontend)"
