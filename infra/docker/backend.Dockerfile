ARG NODE_IMAGE=node:22.22.0-bookworm-slim
FROM ${NODE_IMAGE}

ARG NPM_REGISTRY=https://registry.npmjs.org
ENV npm_config_registry=$NPM_REGISTRY
ENV PNPM_HOME="/pnpm"
ENV PATH="$PNPM_HOME:$PATH"
ENV CI=true

RUN corepack enable && corepack prepare pnpm@10.29.2 --activate

WORKDIR /app

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml .npmrc ./
COPY apps/backend/package.json apps/backend/package.json
COPY apps/storefront/package.json apps/storefront/package.json

RUN pnpm install --frozen-lockfile

COPY apps/backend apps/backend

WORKDIR /app/apps/backend

RUN pnpm build

EXPOSE 9000

CMD ["sh", "-c", "pnpm db:migrate && pnpm seed:m0 && pnpm exec medusa develop --host 0.0.0.0"]
