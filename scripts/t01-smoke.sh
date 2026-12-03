#!/usr/bin/env bash
set -euo pipefail

repo_root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
compose_file="$repo_root/infra/compose.yml"
compose_local_file="$repo_root/infra/compose.local.yml"
fixture="$repo_root/apps/backend/src/modules/whatsapp/__tests__/fixtures/meta-order-webhook.json"
postgres_container="whatsapp-mall-t01-postgres-1"

psql_value() {
  docker exec "$postgres_container" psql -U medusa -d whatsapp_mall -Atc "$1"
}

compose() {
  docker compose -f "$compose_file" -f "$compose_local_file" "$@"
}

curl --fail --silent http://localhost:9000/health >/dev/null
printf 'backend_health=200\n'
curl --fail --silent http://localhost:9000/app >/dev/null
printf 'admin_http=200\n'
curl --fail --silent http://localhost:18000/ >/dev/null
printf 'storefront_http=200\n'

signature="$(openssl dgst -sha256 -hmac 'local-whatsapp-app-secret' "$fixture" | awk '{print $2}')"
first_response="$(curl --fail --silent -X POST http://localhost:9000/webhooks/whatsapp \
  -H 'Content-Type: application/json' \
  -H "X-Hub-Signature-256: sha256=$signature" \
  --data-binary "@$fixture")"
printf 'first_webhook=%s\n' "$first_response"

for _ in $(seq 1 15); do
  intent_status="$(psql_value "select status from whatsapp_order_intent where message_id='wamid.t01.order.0001' limit 1")"
  if [[ "$intent_status" != "pending" && -n "$intent_status" ]]; then
    break
  fi
  sleep 1
done
[[ "$intent_status" == "ready" ]]
printf 'intent_status=%s\n' "$intent_status"

duplicate_response="$(curl --fail --silent -X POST http://localhost:9000/webhooks/whatsapp \
  -H 'Content-Type: application/json' \
  -H "X-Hub-Signature-256: sha256=$signature" \
  --data-binary "@$fixture")"
printf 'duplicate_webhook=%s\n' "$duplicate_response"

psql_value "select 'inbox=' || count(*) from whatsapp_inbox_event; select 'intents=' || count(*) from whatsapp_order_intent; select 'active_reservations=' || count(*) from reservation_item where external_id is not null and deleted_at is null;"

publishable_key="$(psql_value "select token from api_key where type='publishable' and deleted_at is null limit 1")"
checkout_url="$(psql_value "select checkout_url from whatsapp_order_intent order by created_at desc limit 1")"
checkout_token="${checkout_url#*token=}"

checkout_response="$(curl --fail --silent \
  -H "x-publishable-api-key: $publishable_key" \
  "http://localhost:9000/store/whatsapp/checkout/$checkout_token")"
printf 'checkout=%s\n' "$checkout_response"

stripe_status="$(curl --silent -X POST \
  -H "x-publishable-api-key: $publishable_key" \
  -o /tmp/whatsapp-mall-t01-stripe.json \
  -w '%{http_code}' \
  "http://localhost:9000/store/whatsapp/checkout/$checkout_token/payment-session")"
printf 'stripe_payment_session_http=%s body=%s\n' "$stripe_status" "$(cat /tmp/whatsapp-mall-t01-stripe.json)"

cart_id="$(psql_value "select cart_id from whatsapp_order_intent order by created_at desc limit 1")"
curl --fail --silent -X POST \
  -H 'Content-Type: application/json' \
  -H "x-publishable-api-key: $publishable_key" \
  --data "{\"cart_id\":\"$cart_id\"}" \
  http://localhost:9000/store/payment-collections \
  > /tmp/whatsapp-mall-t01-payment-collection.json
payment_collection_id="$(node -e "console.log(require('/tmp/whatsapp-mall-t01-payment-collection.json').payment_collection.id)")"

curl --fail --silent -X POST \
  -H 'Content-Type: application/json' \
  -H "x-publishable-api-key: $publishable_key" \
  --data '{"provider_id":"pp_system_default"}' \
  "http://localhost:9000/store/payment-collections/$payment_collection_id/payment-sessions" \
  > /tmp/whatsapp-mall-t01-manual-session.json

curl --fail --silent -X POST \
  -H "x-publishable-api-key: $publishable_key" \
  "http://localhost:9000/store/carts/$cart_id/complete" \
  > /tmp/whatsapp-mall-t01-order.json
node -e "const x=require('/tmp/whatsapp-mall-t01-order.json'); console.log('manual_fallback_order=' + JSON.stringify({type:x.type,order_id:x.order?.id,total:x.order?.total,currency:x.order?.currency_code,status:x.order?.status,error:x.error}))"
docker exec whatsapp-mall-t01-backend-1 pnpm verify:order-cart

for _ in $(seq 1 10); do
  outbox_status="$(psql_value "select status from whatsapp_outbox_event where topic='whatsapp.order_confirmation' order by created_at desc limit 1")"
  if [[ "$outbox_status" == "sent" ]]; then
    break
  fi
  sleep 1
done
printf 'order_confirmation_outbox=%s\n' "$outbox_status"
psql_value "select 'intent_after_order=' || status from whatsapp_order_intent order by created_at desc limit 1; select 'active_reservations_after_order=' || count(*) from reservation_item where external_id is not null and deleted_at is null;"

compose ps
