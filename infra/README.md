# T01 local stack

The Compose stack contains PostgreSQL 16, Valkey 8, the Medusa 2.23.1
backend, and the tokenized Next.js checkout. Admin is served by the backend at
`http://localhost:9000/app`; checkout runs at `http://localhost:18000/checkout`.

```bash
cp .env.example .env
docker compose -f infra/compose.yml up -d --build
docker compose -f infra/compose.yml ps
```

The lab is disposable. Resetting it removes only the Compose volumes:

```bash
docker compose -f infra/compose.yml down -v
```
