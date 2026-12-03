# ADR-002：T01 本地最小链路验证报告

> 状态：Accepted for T01 evidence · 2026-12-03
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
  → Cart complete
  → Order
  → 订单确认 outbox
```

Stripe 测试模式没有完成真实 Payment Element 支付，因为当前环境没有有效 Stripe test secret/publishable key。支付会话端点按设计返回 `503 stripe_not_configured`，没有伪造支付成功。为了验证下游订单与 outbox，证据中使用 Medusa 内置 system/manual provider 完成本地 fallback；该 fallback 不是 Stripe 收款成功的证据。

## 2. 已核实环境

| 组件 | 实际版本/结果 |
|---|---|
| Medusa | `2.23.1` |
| Node.js | Docker 镜像 `22.22.0` |
| PostgreSQL | `postgres:16-alpine`，运行日志为 PostgreSQL `16.14` |
| Valkey | `ghcr.io/valkey-io/valkey:8`，`valkey_version:8.1.12`，AOF 已启用 |
| 结账页 | Next.js `16.5.0` |
| Stripe provider | `@medusajs/payment-stripe@2.23.1` |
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
- HTTP 快路径与定时补偿 Worker 通过数据库条件更新原子 claim 同一个 Inbox 事件，避免并发生成第二张 Cart
- INBOX 首次处理后状态为 `processed`
- order intent 状态为 `ready`
- 报价原价与 Medusa 重算价分开保存
- 库存 reservation 的 `expires_at - created_at = 00:29:59.992`
- 订单放置后 order intent 状态变为 `completed`，对应 reservation 被删除
- 过期 Worker 使用可注入的 `now` 参数，并处理 active quotes

自动化检查：TypeScript typecheck、Medusa lint、7 个 Jest 单元测试、后端生产构建、Next.js 生产构建、OAS diff 和前端 OAS 类型生成均通过。

## 5. 支付

### 已验证

- `@medusajs/payment-stripe@2.23.1` 可注册到 Payment Module。
- Medusa Cart、payment collection 和 manual/system payment session 可完成本地订单。
- `Cart complete` 返回 `type=order`，订单币种为 `EUR`，订单总额与结账 Cart 一致。
- Stripe payment session 端点在无密钥时返回结构化 `503`，错误码为 `stripe_not_configured`。
- Stripe webhook 审计 subscriber 会在官方 provider 验签后按 Stripe event ID 去重，并写入自有审计表。
- 支付成功订阅只负责 outbox，不在 webhook 请求内直接调用 WhatsApp。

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

Medusa v2 提供机器可读 OAS 与 `@medusajs/medusa-oas-cli`。但当前 `2.23.1` 的公开下载端点在验证时返回 `404`，官方 CLI 回退 latest 又发生超时。

仓库因此采用可复现 workaround：

1. 固化官方 `2.23.0` Store/Admin OAS（`2.23.1` 的公开 REST 契约未发现 breaking diff）。
2. 使用 `@medusajs/medusa-oas-cli` 的 combine/merge 实现与 `swagger-inline`。
3. 合并 `src` 下自定义 route 的 `@oas` JSDoc。
4. 生成 `apps/backend/oas/combined.oas.json`，版本标记为已安装的 `2.23.1`。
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

T01 不接入 PayPal。进入 MVP 前需单独验证其对当前 Medusa `2.23.1` 的兼容性、支付 webhook、退款和维护状态。

## 8. 后续门禁

- 提供 Stripe test credentials 后，完成 Payment Element、真实 test webhook、退款和重复事件测试。
- 用 Meta 后台或客户经理确认 Business App 订单工具政策，再决定 Catalog 二期范围。
- CI 增加：Compose smoke、contract diff、前端类型 diff、Webhook 重复投递、过期 Worker。
- 生产部署不能沿用本 ADR 的 host-network workaround；需要解决目标服务器 Docker bridge 下 Medusa CLI 的数据库连接问题，再进行正式 Compose 部署。
