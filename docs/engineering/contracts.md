# 工程契约

> 状态：草案，未落地 · v0.7 · 2026-12-03
> 关联：[验收标准](../product/acceptance.md) AC-QA-04、AC-QA-05，[ADR-001](../adr/ADR-001-stack.md)，[测试计划](../product/test-plan.md)。

## 1. 契约范围

本文件约束四类跨组件契约：

1. Medusa Store/Admin API 的 OpenAPI 规格；
2. WhatsApp、支付回调与内部异步流程之间的事件；
3. HTTP 错误与前端展示文案之间的映射；
4. 写接口和 Webhook 的幂等语义。

实现必须满足以下事实源关系：

- Medusa 是商品、Cart、Order、Payment、Fulfillment 的事实源。
- `order_intent`、`conversation_cart`、Inbox、Outbox 属于自研模块，必须持久化在 PostgreSQL。
- WhatsApp 消息状态不能修改订单支付或履约状态。
- 前端不传实例或租户标识；实例由服务端根据 WABA/phone number ID 解析。

## 2. Medusa OpenAPI 契约

### 2.1 生成与锁定

`@medusajs/medusa-oas-cli` 版本必须与锁定的 Medusa minor 对应，并写入 lockfile。当前代码结构确定后，从仓库根目录执行：

```bash
pnpm install --frozen-lockfile
npx medusa-oas oas \
  --type combined \
  --paths ./apps/backend/src \
  --out-dir ./apps/backend/oas
```

产物固定为 `apps/backend/oas/combined.oas.json`，该文件是前端与第三方集成使用的 API 锁文件，必须提交。CI 不使用 `--force`，生成的 OAS 校验失败时直接失败。

若 Medusa 或 OAS CLI 版本变化，PR 必须同时包含：

- lockfile 变化；
- `oas/combined.oas.json` 重新生成结果；
- OpenAPI diff 摘要；
- 前端生成类型的同步变化；
- 对 breaking change 的处理说明。

### 2.2 兼容性规则

- 新增可选字段、端点或枚举值通常视为兼容变更，但仍需检查所有消费者。
- 删除字段、收窄类型、修改必填性、改变错误码或修改已有语义视为 breaking change。
- breaking change 必须提供迁移窗口、旧版兼容层或明确的前后端同步发布方案。
- 不允许手工编辑 `oas/combined.oas.json` 或生成的 API 类型。
- 前端 API 类型必须从 OAS 生成；`@medusajs/types` 只能补充 Medusa 上游类型，不能替代项目契约。

### 2.3 CI 检查

首个实现 `pnpm oas:check` 的 PR 必须完成以下步骤：

1. 在临时目录重新生成 `combined.oas.json`；
2. 校验 OAS；
3. 与已提交版本做字节级 diff；
4. 重新生成前端类型并检查工作区是否出现未提交变化；
5. 输出 `artifacts/verification/<sha>/openapi/` 下的 diff、生成日志和校验结果。

## 3. 内部事件契约

### 3.1 公共信封

所有 Inbox、Outbox 和内部异步事件使用同一个稳定信封：

```json
{
  "schema_version": "1.0",
  "event_id": "evt_01J...",
  "event_type": "order.intent.created",
  "occurred_at": "2026-12-03T10:00:00.000Z",
  "producer": "whatsapp",
  "instance_id": "instance_xxx",
  "correlation_id": "corr_xxx",
  "causation_id": "inbox_xxx",
  "aggregate": {
    "type": "order_intent",
    "id": "oi_xxx",
    "version": 1
  },
  "payload": {}
}
```

字段约束：

- `event_id` 全局唯一；Outbox 以该字段建立唯一约束。
- `event_type` 使用稳定的点号命名，事件名一旦发布不可复用为不同语义。
- `occurred_at` 只表示业务发生时间，不能用于判断全局处理顺序。
- `instance_id` 是服务端解析出的部署实例标识，不是前端传入的租户参数。
- `correlation_id` 贯穿 WhatsApp webhook、order intent、Cart、支付、Outbox 和通知。
- `causation_id` 指向触发当前事件的上一事件或外部事件记录。
- `aggregate.version` 用于同一业务对象的乐观并发和乱序检测；没有版本语义时可省略。

首批事件类型至少包括：

```text
whatsapp.message.received
whatsapp.message.status.updated
order.intent.created
order.intent.cancelled
cart.checkout_link.issued
order.placed
order.payment.captured
order.fulfillment.shipped
order.refund.succeeded
order.cod_payment.collected
```

### 3.2 投递语义

- Inbox 与 Outbox 均采用 at-least-once，不承诺 exactly-once。
- 所有消费者必须按事件 ID 或业务唯一键幂等。
- 不保证全局顺序；消费者必须接受重复、迟到和跨聚合乱序。
- Meta 与 Stripe 原始事件先持久化，再执行异步转换。
- 原始 Webhook 保留加密存储、访问控制和明确保留期，不能直接作为内部长期业务契约。

### 3.3 Schema 与兼容性

事件 JSON Schema 建议放在 `packages/shared/contracts/events/<major>/`，文件名为 `<event_type>.schema.json`。

- 同一 major 内只做向后兼容的增量变更。
- 删除字段或改变语义必须提升 major，并保留至少一个迁移窗口。
- 未知可选字段不得导致消费者拒绝整个事件。
- 生产消息中禁止出现支付凭证、完整聊天原文或非必要 PII。

## 4. 统一错误格式

所有自研 JSON API 和前端可处理的业务错误使用以下结构：

```json
{
  "error": {
    "code": "PAYMENT_AMOUNT_MISMATCH",
    "message_key": "checkout.errors.payment_amount_mismatch",
    "retryable": false,
    "correlation_id": "corr_xxx",
    "details": {}
  }
}
```

字段语义：

| 字段 | 约束 |
|---|---|
| `code` | 稳定机器码，大写下划线；前端、日志和测试以该字段判断分支 |
| `message_key` | i18n key，不在后端返回可直接展示的自然语言 |
| `retryable` | `true` 仅表示相同请求可能在幂等前提下重试成功 |
| `correlation_id` | 必须与日志、Inbox/Outbox 和支持排查记录一致 |
| `details` | 可选、结构化、无 PII、无密钥、无第三方原始敏感载荷 |

建议 HTTP 映射：

- `400`：请求格式或业务参数错误；
- `401`/`403`：认证或实例作用域失败；
- `404`：对象不存在或当前实例下不可见；
- `409`：状态冲突、幂等键复用、版本冲突；
- `422`：格式正确但业务规则不满足；
- `429`：限流；
- `500`/`503`：内部错误或暂时不可用。

## 5. 幂等规则

### 5.1 外部 Webhook

| 来源 | 幂等键 | 保存要求 |
|---|---|---|
| Meta WhatsApp | `instance_id + message_id`；状态事件另含目标消息 ID 与状态时间 | 原始事件与转换结果均持久化 |
| Stripe | `instance_id + event.id` | 校验签名、关联对象、金额和币种后处理 |

重复事件返回成功接收，不重复创建 order intent、付款、退款或 Outbox 消息。

### 5.2 写接口 `Idempotency-Key`

创建 order intent、创建/重发结账链接、退款、取消订单等写接口必须接受 `Idempotency-Key`：

- 长度 16–128，只允许可打印 ASCII；
- 作用域为 `instance_id + actor/consumer scope + method + route template + key`；
- 同时保存规范化请求体 SHA-256；
- 相同键和相同请求体返回首次响应，可带 `Idempotency-Replayed: true`；
- 相同键但请求体不同返回 `409 IDEMPOTENCY_KEY_REUSED`；
- 首次请求仍在处理中时返回 `409 REQUEST_IN_PROGRESS` 或可查询的 `202`；
- 至少保存 24 小时；支付、退款和结账链接命令建议保存 7 天。

幂等缓存不能保存密钥、卡数据或完整 PII 请求体。异步命令应返回资源 ID 和状态查询地址，调用方不能仅依赖 HTTP 响应推断最终结果。

### 5.3 业务唯一约束

HTTP 幂等层之外仍需数据库唯一约束：

- `order_intent`: `instance_id + waba_id + message_id`；
- `conversation_cart`: 活跃记录必须满足业务规定的唯一性；
- 同一 conversation cart 在 5 分钟重复提交窗口内只对应一个活跃 order intent/Medusa Cart；
- Inbox、Outbox、支付回调和退款记录均需数据库级唯一键。

## 6. Webhook Fixture

### 6.1 目录与命名

建议结构：

```text
test/fixtures/webhooks/
├─ meta/
│  └─ <graph-version>/
│     ├─ text-message.json
│     ├─ interactive-reply.json
│     ├─ order-message.json
│     ├─ status-delivered.json
│     ├─ status-failed.json
│     └─ malformed-order.json
└─ stripe/
   └─ <api-version>/
      ├─ payment-intent-succeeded.json
      ├─ payment-intent-failed.json
      ├─ refund-succeeded.json
      └─ duplicate-event.json
```

每个外部 fixture 必须配套一个期望的内部 canonical event JSON。Fixture 中只使用合成身份，不提交真实手机号、姓名、地址、客户数据或生产对象 ID。

### 6.2 验签测试

- Meta 测试必须对原始请求字节计算 HMAC-SHA256，并验证 `X-Hub-Signature-256`。
- Stripe 测试必须验证 `Stripe-Signature` 与原始 body。
- 测试密钥只来自测试环境变量或固定无害值。
- 正确签名、缺失签名、错误签名、修改 body 后复用签名都必须覆盖。
- 重复投递、批量 payload、未知字段、错误实例映射和时间戳异常必须有 fixture。

## 7. 待登记事项

- 待登记：TypeScript API 类型生成器尚未锁定（候选如 `openapi-typescript` 或 `orval`）；首个契约 PR 必须固定工具、版本、输出目录与生成命令。
- 待登记：OpenAPI breaking-change 检查采用自研 diff 脚本还是第三方工具；首个契约 PR 必须给出可执行门禁。
- 待登记：事件 JSON Schema 验证库与测试 fixture 保留周期；在测试骨架 PR 中固定。
