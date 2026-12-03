# T01 local stack

The Compose stack contains PostgreSQL 16, Valkey 8, the Medusa 2.23.0
backend, and the tokenized Next.js checkout. Admin is served by the backend at
`http://localhost:9000/app`; checkout runs at `http://localhost:18000/checkout`.

```bash
cp .env.example .env
./scripts/t01-up.sh
docker compose -f infra/compose.yml -f infra/compose.local.yml ps
```

`scripts/t01-up.sh` starts PostgreSQL, Valkey, and Medusa first, reads the
publishable API key created by the idempotent seed, then recreates the
storefront with `NEXT_PUBLIC_MEDUSA_PUBLISHABLE_KEY`. This is required for the
checkout page to load without a manual key-injection step.

The lab is disposable. Resetting it removes only the Compose volumes:

```bash
docker compose -f infra/compose.yml -f infra/compose.local.yml down -v
```

`compose.yml` is the bridge-network shape and binds published ports to
`127.0.0.1`. `compose.local.yml` is the Linux host-network override used only
for this T01 workstation. Production must run without the local override and
with `NODE_ENV=production`; startup rejects local/default secrets, missing
instance/WABA identifiers, the default database password, localhost CORS or
backend URLs, and unsigned test webhooks.
