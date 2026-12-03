# ADR-002：T01 本地最小链路验证报告

> 状态：Accepted for T01 evidence · v0.5（PR #14 第四轮旧 PI/session 归属复核后）· 2026-12-03
> 范围：本地 Docker Compose、Medusa v2、WhatsApp webhook 契约、OAS、支付链路验证
> 关联：[ADR-001](ADR-001-stack.md) · [T01 证据](../evidence/T01/README.md)

## 1. 结论

Medusa v2 可以作为商城内核，官方 Stripe provider 可以按 PaymentIntent + Payment Element 接入。当前已经把以下本地链路真实跑通并留下证据：

```text
签名 WhatsApp order webhook
  → Inbox 去重
  → order intent
  → Medusa Cart
  → 30 分钟库存预占
  → 签名结账链接
  → 结账页
  → Stripe payment webhook / 本地 manual fallback
  → 服务端完成 Cart
  → Order + 结账轮询
  → 订单确认 outbox
```

Stripe 测试模式没有完成真实 Payment Element 支付，因为当前环境没有有效 Stripe test secret/publishable key。支付会话端点按设计返回 `503 stripe_not_configured`，没有伪造支付成功。服务端补单路径已实现为：Stripe `payment_intent.succeeded` 事件由独立 reconciler claim，带分布式锁调用 Medusa `completeCartWorkflow`，前端只轮询结账状态。为了验证下游订单、订单号回写与 outbox，证据中使用 Medusa 内置 system/manual provider 完成本地 fallback；该 fallback 不是 Stripe 收款成功的证据。

## 2. 已核实环境

| 组件 | 实际版本/结果 |
|---|---|
| Medusa | `2.23.0`（运行时、CLI、各 `@medusajs/*` 包与 OAS 版本一致） |
| Node.js | Docker 镜像 `22.22.0` |
| PostgreSQL | `postgres:16-alpine`，运行日志为 PostgreSQL `16.14` |
| Valkey | `ghcr.io/valkey-io/valkey:8`，`valkey_version:8.1.12`，AOF 已启用 |
| 结账页 | Next.js `16.5.0` |
| Stripe provider | `@medusajs/payment-stripe@2.23.0` |
| 管理端 | Medusa Admin，`GET /app = 200` |
| Compose 服务 | PostgreSQL、Valkey、backend、storefront 全部 `healthy` |

Docker Hub 在当前网络无法稳定访问，因此 Compose 默认通过可达镜像源：

- Node：`docker.m.daocloud.io/library/node:22.22.0-bookworm-slim`
- Valkey：`ghcr.io/valkey-io/valkey:8`
- npm：`registry.npmmirror.com`，`@posthog` scope 回退官方 npm registry

这些镜像地址均可由 `NODE_IMAGE` / `NPM_REGISTRY` 环境变量覆盖。

## 3. WhatsApp 契约核实

官方 Cloud API 的 order webhook 已核实，关键字段为：

- `catalog_id`
- `product_retailer_id`
- `quantity`
- `item_price`
- `currency`
- `text`

Meta 明确要求使用 `user_id` / `from_user_id` 识别用户；用户启用用户名后，`wa_id` / `from` 可能缺失。本地实现优先保存 BSUID，并在缺失时回退手机号。

官方文档同时说明：WhatsApp cart 只存在于某个聊天线程和当前设备，不能跨设备；发送后购物车被清空且不可编辑。因此本项目仍应维护自己的 `conversation_cart`，不能把 Meta 聊天购物车当作持久购物车。

**T01 边界**：`conversation_cart` 当前只有表结构和模型，没有验证加购、改数量、删除、会话恢复或多轮对话行为。本文后续“链路跑通”只指 Meta order webhook → order intent → Medusa Cart，不代表 conversation cart 已实现。

来源：

- <https://developers.facebook.com/documentation/business-messaging/whatsapp/webhooks/reference/messages/order>
- <https://developers.facebook.com/docs/whatsapp/cloud-api/guides/sell-products-and-services>

### 政策待确认

“2026-11-15 起移除 WhatsApp Business App 订单工具”这一具体日期和范围，没有在本次可访问的 Meta Cloud API changelog 中找到独立公告。当前官方 order webhook 仍然存在，已按官方 payload 完成本地模拟；但“Business App 订单工具下线”的运营结论应继续由 Meta Business 后台/客户经理确认，不能只依赖会议转述。

## 4. Webhook、幂等和库存

验证结果：

- 有效 `X-Hub-Signature-256`：接受，HTTP `200`
- 非法签名：拒绝，HTTP `401`
- 同一 `wamid` 投递两次：Inbox 仍为 1 条、order intent 仍为 1 条、活跃 reservation 仍为 1 条
- HTTP 快路径与定时补偿 Worker 通过数据库条件更新原子 claim 同一个 Inbox 事件；claim 写入 `lease_until + claim_owner`，旧 owner 不能终结新 lease，超时未完成的事件可被回收，最多 5 次后进入 `dead`
- INBOX 首次处理后状态为 `processed`
- order intent 状态为 `ready`
- 报价原价与 Medusa 重算价分开保存
- 库存 reservation 的 `expires_at - created_at = 00:29:59.992`
- 订单放置后 order intent 状态变为 `completed`、写回 `completed_order_id`，对应 reservation 被删除
- 创建 Cart、创建 reservation 或 ready 状态回写失败时，会释放本次已创建的库存预占与 Cart
- 过期 Worker 清理 `pending` / `ready` 超时 intent 和失败 intent 的残留资源，并删除过期 Cart
- Outbox claim 使用 `FOR UPDATE SKIP LOCKED + lease_until + claim_owner`，失败按指数退避重试，第 5 次失败进入 `dead`
- Stripe 事件按 event ID 唯一去重，成功事件使用同样的 owner token claim / 重试机制
- 状态迁移使用 CAS：`pending → ready`、`pending → failed` 才允许更新；过期不会覆盖为 ready，ready 不会被失败路径回滚
- Inbox 在 intent 已 ready/completed 后才失败时，只作废未发送的 checkout-link outbox，不删除 Cart/reservation

自动化检查：TypeScript typecheck、Medusa lint、**37 个 Jest 单元测试**，以及 `test:integration:modules` 命令的 **23 个结果（13 个 DB-backed + 9 个重复执行的 domain unit + 1 个 Stripe 精度单测）**、后端生产构建、Next.js 生产构建、OAS diff 和前端 OAS 类型生成均通过。不能把这些总数写成“模块集成测试”。

## 5. 支付

### 已验证

- `@medusajs/payment-stripe@2.23.0` 可注册到 Payment Module。
- Medusa Cart、payment collection 和 manual/system payment session 可完成本地订单。
- 服务端 `completeCartWorkflow` 返回 Order，订单币种为 `EUR`，订单总额与结账 Cart 一致。
- 前端金额使用 Medusa 主单位直接格式化；€60 在结账页显示为 `€60.00`，不再错误显示 `€0.60`
- checkout token 包含一次性 nonce；payment-session 原子消费 nonce，已有 Stripe session 直接复用，Provider 创建失败会释放 nonce 以支持重试
- 支付成功后由服务端 reconciler 完成 Cart；前端不再自行调用 `Cart complete`，支持 `redirect: if_required` 的 3DS 回跳轮询
- reconciler 在 complete 前读取 Stripe PaymentIntent，校验状态、精确金额、币种、PaymentIntent ID、session ID、order intent、Cart 和实例 ID；不一致时事件进入 dead 并产生 critical alert
- expiry 与 reconciler 共用 per-intent Redis 分布式锁；expiry 先查询 PaymentIntent。可取消状态先 cancel，再删 Cart/预占；`processing` 时不删资源并下轮重试
- 如果取消前 PaymentIntent 已成功：Cart 仍可完成则补单（`completed_after_expiry`）；无法完成时调用 Stripe Refund，使用幂等键防止重复退款，并产生 critical alert
- canceled / failed PaymentIntent 会释放 checkout nonce 和旧 session，允许顾客重新创建 PaymentIntent
- `claimStripeEvents` 返回真实 `payload`；job 不再依赖测试 mock 注入事件体
- 旧 PaymentIntent 通过独立映射表继续关联 intent；cancel/fail reset 会删除 Medusa payment session，但保留旧 PI 映射
- 退款前通过 `order_cart` 确认确实无订单；complete 成功或查询到订单后，bookkeeping 失败只重试，不退款
- 可重试的履约错误保留事件并退避；只有确认不可履约且无订单才退款
- mismatch 进入 `manual_review` 终态，expiry 跳过且告警按 intent 去重；processing 超过 30 分钟也进入 manual review
- checkout 状态在 nonce 消费后仍可读取；已完成订单即使 token 过支付窗口，也用有效签名展示订单号
- Stripe payment session 端点在无密钥时返回结构化 `503`，错误码为 `stripe_not_configured`。
- Stripe webhook 审计 subscriber 会在官方 provider 验签后按 Stripe event ID 去重，并写入自有审计表。
- 支付 webhook 不在请求内直接调用 WhatsApp；成功事件由 reconciler 完成订单，后续订单确认仍走 outbox。

### 阻塞

没有有效的 Stripe test secret key、publishable key 和 webhook secret，以下未宣称通过：

- Stripe Payment Element 真实挂载
- Stripe test PaymentIntent 授权/捕获
- Stripe CLI 转发真实 webhook
- Stripe test-mode 退款

补齐三个测试密钥后，可直接重跑同一 Compose 栈，无需修改代码：

```dotenv
STRIPE_API_KEY=sk_test_...
STRIPE_WEBHOOK_SECRET=whsec_...
NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY=pk_test_...
```

## 6. OpenAPI

Medusa v2 提供机器可读 OAS 与 `@medusajs/medusa-oas-cli`。为避免“2.23.0 upstream spec + 2.23.1 artifact 版本号”的口径不一致，T01 将运行时全部锁定到 `2.23.0`，并使用同版本官方 Store/Admin OAS。

仓库采用可复现流程：

1. 固化官方 `2.23.0` Store/Admin OAS。
2. 使用 `@medusajs/medusa-oas-cli` 的 combine/merge 实现与 `swagger-inline`。
3. 合并 `src` 下自定义 route 的 `@oas` JSDoc。
4. 从 `@medusajs/medusa/package.json` 读取 `installedVersion`，与 upstream 默认版本一致，生成 `apps/backend/oas/combined.oas.json`。
5. 使用 `openapi-typescript` 生成前端类型。
6. CI 重新生成并逐字节 diff 锁文件。

生成文件包含：

- `/webhooks/whatsapp`
- `/store/whatsapp/checkout/{token}`
- `/store/whatsapp/checkout/{token}/payment-session`

## 7. PayPal

npm 未发现 Medusa v2 官方 PayPal payment provider。当前候选为社区包：

- 包：`@alphabite/medusa-paypal@0.2.6`
- 许可证：MIT
- 发布时间：2026-04-17
- 仓库：<https://github.com/alphabite-dev/medusa-paypal>

T01 不接入 PayPal。进入 MVP 前需单独验证其对当前 Medusa `2.23.0` 的兼容性、支付 webhook、退款和维护状态。

## 8. PR #14 评审修复

| 评审项 | 处理 |
|---|---|
| 失败路径释放库存预占 | 记录本次 Cart / reservation ID；失败时释放。崩溃恢复先清理旧资源；过期与失败 intent 也有清扫 |
| Inbox claim 租约 | 增加 `lease_until`，条件更新原子 claim；超时 `processing` 可由 Worker 回收 |
| 结账金额 /100 | 删除错误换算，统一按 Medusa 主单位格式化；截图证据显示 `€60.00` |
| 服务端支付补单 | Stripe 成功事件由 reconciler 使用 Redis 分布式锁完成 Cart；expiry/reconciler 共用锁；late payment 可补单或自动退款 |
| 支付金额/关联校验 | 校验 succeeded、精确最小货币单位金额、币种、PI/session/intent/cart/instance metadata；失败拒绝完成并入 dead/告警 |
| checkout token / payment-session 幂等 | token 带 nonce；原子消费、失败释放、已有 session 复用，防止重复 PaymentIntent |
| Outbox 原子 claim + 重试 | `SKIP LOCKED`、租约、指数退避、dead letter、多实例防重复 |
| Compose 生产保护 | 生产启动断言拒绝本地/过短 secret、默认 DB 密码、localhost CORS/checkout/backend URL、缺失实例/数据库/Redis 标识和 unsigned test payload；基础端口只绑 `127.0.0.1` |
| OAS 版本口径 | 运行时锁定 `2.23.0`，OAS 同版本，`installedVersion` 读取包版本 |

P1 同时处理：terminal intent 不重建 Cart；Region / Shipping / Stock Location 显式配置并校验；WABA / phone number ID 入站校验；recipient 使用 HMAC-SHA256；Outbox / Stripe 唯一键冲突捕获；claim owner token；Inbox dead-letter；PaymentIntent cancel/fail 后释放 nonce；migration `up → down → up`；CI workflow 已加入 PostgreSQL integration 与迁移循环步骤。

`scripts/t01-up.sh` 会自动等待 backend seed、读取 publishable API key 并注入 storefront，随后重建 storefront；QA 已用该单命令链复现 €60 订单页。GitHub Actions 账单问题未解决，因此本 ADR 只记录 workflow 已就位，不声称 CI 已通过。

### 第二轮增量复核

| P0 | 处理 |
|---|---|
| 过期后支付不退款/不补单 | expiry 与 reconciler 共用 per-intent 锁；可取消 PaymentIntent 先取消再清理，processing 时延后；已支付且库存可履约则补单，否则 Stripe 幂等退款并入 critical alert |
| PaymentIntent 金额/币种/订单关联未校验 | complete 前校验 succeeded、精确金额、币种、PI/session/intent/cart/instance；不一致拒绝并入 dead/告警 |
| ready/failed/expiry 状态被覆盖 | `markOrderIntentReady`/`markOrderIntentFailed` 均加 CAS；ready 后 Inbox 二次失败只作废未发送链接 outbox，不清理 Cart/reservation |

### 第三轮增量复核

| 问题 | 处理 |
|---|---|
| 订单已成功后误退款 | complete 成功即查询 `order_cart`；bookkeeping 失败返回待重试，不再 refund。退款前再次确认无订单 |
| expired 分支泄漏新建 Cart/预占 | expired catch 调用 owner-fenced `releaseInboxSideEffects`，并作废 checkout-link outbox |
| old session / old PI 丢失 | 删除旧 Medusa payment session；PI 映射表保留历史；success 再从 PI metadata 的 intent ID 兜底关联 |
| claimStripeEvents 无 payload | SQL returning 补 `payload`；新增真实 service 返回形状的 job 测试及 mock Stripe late_ok/late_refund/mismatch 场景 |

P1 同时处理：退款幂等键含 PI ID；mismatch 终态与单次告警；processing 最长延后 30 分钟；owner CAS fence cleanup；complete 结果必须是 distinct order ID；expiry 清理前查询 `order_cart`；3-decimal 货币单测；storefront 生产 build env 已在启动文档与 guard 中明确。

### 第四轮增量复核

| 问题 | 处理 |
|---|---|
| reset 后旧 PI 成功被误判 mismatch | PI 归属改为当前 PI 或映射表归属二者之一；session/cart/instance 可由映射记录提供；新增旧 PI 在新 PI 当前时仍补单的测试 |
| 旧 canceled/failed 删除当前 session | 只有 intent `ready` 且当前 PI ID 等于事件 PI 时才删除/reset；旧 PI 事件只忽略 |
| 可重试错误被字符串 blacklist 退款 | 只对 Medusa `INSUFFICIENT_INVENTORY` 明确码退款；Payment session 等未知/瞬时错误退避重试 |
| 订单归属、mismatch、批处理健壮性 | order ID 必须同时属于对应 Cart；mismatch 排除 completed；非成功事件分支独立 try/catch/retry |

P1 同时处理：mapping 表记录 session/cart/instance；completed CAS 接受 manual review 的后续补单但不覆盖 completed；manual-review runbook；Stripe retrieve 失败返回结构化 503；Stripe HTTP 10 秒 timeout；`t01-smoke.sh` 通过 Medusa Query 直接验证真实 `order_cart` link。

## 9. 后续门禁

- 提供 Stripe test credentials 后，完成 Payment Element、真实 test webhook、退款和重复事件测试。
- 用 Meta 后台或客户经理确认 Business App 订单工具政策，再决定 Catalog 二期范围。
- GitHub 账单恢复后运行现有 CI（现已含 PostgreSQL module integration、migration up/down/up、contract diff 和前端类型 diff）。
- 生产部署不加载 `compose.local.yml`；基础 Compose 已使用 bridge 网络并把宿主机端口限制在 `127.0.0.1`。
