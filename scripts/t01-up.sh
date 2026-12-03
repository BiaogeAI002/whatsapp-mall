#!/usr/bin/env bash
set -euo pipefail

repo_root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
compose_file="$repo_root/infra/compose.yml"
compose_local_file="$repo_root/infra/compose.local.yml"

compose() {
  docker compose -f "$compose_file" -f "$compose_local_file" "$@"
}

# Start the backend first so its migration seed has created the publishable key
# before the browser-facing checkout container receives that key.
compose up -d --build postgres valkey backend

backend_container="$(compose ps -q backend)"
for _ in $(seq 1 90); do
  health="$(docker inspect -f '{{.State.Health.Status}}' "$backend_container" 2>/dev/null || true)"
  if [[ "$health" == "healthy" ]]; then
    break
  fi
  sleep 1
done
if [[ "${health:-}" != "healthy" ]]; then
  compose logs --tail 120 backend
  exit 1
fi

publishable_key="$(
  compose exec -T postgres psql \
    -U "${POSTGRES_USER:-medusa}" \
    -d "${POSTGRES_DB:-whatsapp_mall}" \
    -Atc "select token from api_key where type='publishable' and deleted_at is null limit 1"
)"
if [[ -z "$publishable_key" ]]; then
  printf 'No publishable API key was created by the T01 seed.\n' >&2
  exit 1
fi

NEXT_PUBLIC_MEDUSA_PUBLISHABLE_KEY="$publishable_key" \
  compose up -d --build --force-recreate storefront

storefront_container="$(compose ps -q storefront)"
for _ in $(seq 1 90); do
  health="$(docker inspect -f '{{.State.Health.Status}}' "$storefront_container" 2>/dev/null || true)"
  if [[ "$health" == "healthy" ]]; then
    break
  fi
  sleep 1
done
if [[ "${health:-}" != "healthy" ]]; then
  compose logs --tail 120 storefront
  exit 1
fi

printf 'T01 storefront ready with publishable API key: http://localhost:18000/checkout\n'
