# 本地开发指南

> 状态：草案，未落地 · v0.7 · 2026-12-03
> 关联：[ADR-001-stack.md](../adr/ADR-001-stack.md)（技术栈与代码结构）、[deployment.md](../operations/deployment.md)（部署拓扑）
> 说明：代码尚未开工。本文的命令与目录为目标状态，凡是依赖 T01 选型验证后才能确定的，均标注「T01 待补」。

## 1. 前置要求

- **Node.js >= 22.22.0**（ADR-001 锁定 22 LTS）。
- **pnpm**（workspace 包管理；具体版本以根 `package.json` 的 `packageManager` 为准，T01 落地）。
- **Docker + Docker Compose v2**（本地依赖栈）。
- **Git**；网络受限时配置 `HTTP(S)_PROXY`，不要提交代理配置。
- 可选工具：Stripe CLI（本地转发支付回调）、cloudflared 或 ngrok（本地接 WhatsApp webhook 冒烟）。

## 2. 仓库结构（规划，T01 落地）

```text
whatsapp-mall/
├─ apps/
│  ├─ backend/          # Medusa v2 + 自研 whatsapp 模块
│  └─ storefront/       # Next.js 16.5，MVP 仅保留 checkout 路由
├─ packages/
│  └─ shared/           # 契约类型、常量、错误码
├─ infra/
│  ├─ compose.yml       # 本地/单机依赖栈
│  ├─ Caddyfile
│  └─ provision/        # 店铺开通脚本（Region/币种/税/运费/支付/渠道/库位）
├─ docs/
└─ .github/workflows/
```

- `apps/backend`：Medusa 后端与 `whatsapp` 模块（`WhatsAppProvider`、webhook 入口、Inbox/Outbox、order intent、conversation cart、库存预占过期 Worker、COD 关单 Worker）。
- `apps/storefront`：结账页（购物车确认 → 地址 → 配送 → 支付 → 结果），不包含商品浏览/搜索页。
- `packages/shared`：前后端共用的错误码与契约类型；类型从 OAS 生成，不手写重复类型。

## 3. 本地依赖栈（Compose）

`infra/compose.yml` 提供：

| 组件 | 镜像 | 本地用途 |
|---|---|---|
| PostgreSQL | `postgres:16-alpine` | Medusa 业务库 |
| Valkey | `valkey/valkey:8-alpine`（AOF） | Medusa 事件总线 / outbox 重放 |
| MinIO | `minio/minio` | 本地媒体（商品图），生产用 R2 / S3 |

```bash
docker compose -f infra/compose.yml up -d
```

端口、数据卷与初始 bucket 名以 `infra/compose.yml` 为准（T01 待补最终值）。

## 4. 首次启动（目标命令，T01 待补实际脚本名）

```bash
pnpm install
cp .env.example .env          # 填入本地值，绝不提交
docker compose -f infra/compose.yml up -d
pnpm --filter backend db:migrate
pnpm --filter backend seed
pnpm --filter backend dev      # Medusa develop，默认 9000
pnpm --filter storefront dev   # Next.js，默认 8000
```

- Admin：`http://localhost:9000/app`（简体中文在 Profile 切换）。
- 结账页：`http://localhost:8000/{locale}/checkout/<token>`。
- 迁移与 seed 的具体命令、workspace 包名在 T01 骨架落地后回填本文。

## 5. Seed 与测试账号

Seed 目标（T01 待补实现位置与命令）：

- Region + 币种（至少一个本币 Region、一个多币种 Region）。
- 税率（MVP 含税价 + 单税率/Region）、配送选项与运费、库存地点、销售渠道。
- 示例商品：普通商品、多规格商品、多币种商品、售罄商品各一，图片上传到 MinIO。
- 管理员账号与测试顾客账号。

约定：

- Admin 账号由 seed 或 Medusa CLI 创建（命令 T01 待补）；测试环境专用口令，不进仓库、不进 PR。
- Stripe 使用 test mode 密钥与测试卡；本地回调用 `stripe listen --forward-to localhost:9000/<webhook-path>`（路径 T01 待补）。
- WhatsApp 本地一律用 FakeWhatsAppProvider（合法 `X-Hub-Signature-256` fixture、捕获出站消息），不连真实 Meta；真实测试 WABA 只做人工冒烟（前置条件见 open-questions #3）。
- 媒体：MinIO 控制台默认 `http://localhost:9001`；真机冒烟 WhatsApp 拉图时用临时隧道把 MinIO 暴露为公网 HTTPS。

## 6. 常用命令

| 目的 | 命令 | 状态 |
|---|---|---|
| 安装依赖 | `pnpm install` | 目标 |
| Lint | `pnpm lint` | 目标（T01 待补实际脚本） |
| 类型检查 | `pnpm typecheck` | 目标 |
| 单元测试 | `pnpm test` | 目标（Jest） |
| 集成测试 | `pnpm test:integration` | T01 待补（真实 PG + Valkey） |
| 构建 | `pnpm build` | 目标 |
| 生成 OAS | `npx medusa-oas oas --type combined --paths ./apps/backend/src --out-dir ./apps/backend/oas`（仓库根执行） | 目标（AC-QA-04） |
| 生成前端类型 | `pnpm --filter shared generate:types` | T01 待补（从 OAS 生成） |
| 迁移 up/down/up | —— | T01 待补本地执行方式（AC-QA-02） |

## 7. 环境变量（分类，值不入库）

| 类别 | 变量 | 说明 |
|---|---|---|
| 数据库 | `DATABASE_URL` | PostgreSQL 连接串 |
| 缓存/队列 | `REDIS_URL`（指向 Valkey） | 事件总线 / outbox |
| 实例 | `INSTANCE_ID` | 多租户预留的实例标识，不是数据库列 |
| 会话/签名 | JWT / session secret、结账链接签名密钥 | 结账 token 一次性、短时效 |
| Stripe | `STRIPE_API_KEY`、`STRIPE_WEBHOOK_SECRET` | test mode 本地；生产分离 |
| Meta / WhatsApp | App Secret、verify token、System User Token、phone number ID、WABA ID | 最小权限；本地不配真实值 |
| 媒体 | S3 endpoint / bucket / key / secret | 本地指向 MinIO |

`.env.example` 是唯一模板；真实密钥只在本机或 secret manager，测试与生产分离（AC-SEC-06）。

## 8. 本地调试链路

- **结账链接**：由 order intent 生成签名 token；本地生成/重发脚本 T01 待补（Admin 重发入口同源）。
- **出站消息**：FakeWhatsAppProvider 捕获的消息查看方式 T01 待补（建议落 `artifacts/` 或本地日志）。
- **Webhook 重放**：Meta/Stripe fixture 重放与签名校验方式 T01 待补（fixture 版本化，见 AC-QA-05）。

## 9. 测试

- 单元测试：Jest（Medusa 默认），覆盖自研粘合代码。
- 集成测试：真实 PostgreSQL + Valkey，覆盖 Inbox 去重、Outbox 租约重试、order intent 幂等、库存 30 分钟 TTL、并发抢库存等（design-backlog P0）。
- E2E：Playwright 二期（P1 冒烟：结账主路径，含简中与一个 RTL 页面）。
- 覆盖率口径见 AC-QA-03：自研 ≥80%，支付/订单/库存/webhook ≥90%，Medusa 上游不计入分母。

## 10. 常见问题

- **端口冲突**：确认 9000（backend）、8000（storefront）、5432、6379、9000/9001（MinIO）未被占用。
- **迁移失败**：仅本地可 `docker compose down -v` 重置数据卷，然后重新 migrate + seed；staging/prod 禁止。
- **MinIO 桶不存在**：启动脚本或 seed 负责建桶，手动调试时先在控制台创建。
- **依赖安装失败**：检查 pnpm store 与代理；锁文件冲突以 `pnpm-lock.yaml` 为准，不手改。
- **WhatsApp 图片拉不到**：检查媒体 URL 是否公网 HTTPS、Content-Type 是否图片类型。

## 11. T01 待补清单

1. workspace 实际包名与 scripts（lint / typecheck / test / build / migrate / seed）。
2. 迁移与 seed 的准确命令与执行位置。
3. Stripe webhook 路径与 Stripe CLI 事件过滤参数。
4. Meta webhook 本地隧道方式与 verify token 调试步骤。
5. Admin 用户创建命令与测试账号清单。
6. 前端类型生成命令与 OAS 锁文件位置。
7. Compose 端口、卷名、MinIO bucket 名最终值。
