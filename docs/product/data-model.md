# 数据模型（草案）

> 状态：草案，未落地 · v0.7 · 2026-12-03
> 范围：MVP 自有表（order_intent / conversation_cart / outbox / retailer 映射 / customer identity / PII）；Medusa 原生表不在本文件重复。
> 关联：[docs/README.md](../README.md) 术语表、[design-backlog.md](design-backlog.md) P0、[acceptance.md](acceptance.md)、[overview.md](../architecture/overview.md)

## 0. 约定

- 数据库：PostgreSQL 16；字段类型与索引为设计草案，T01 按 Medusa v2 module/migration 落地时核实。
- 实例（tenant）不是数据库列：`instance_id` 来自 env `INSTANCE_ID`，由服务端注入；silo 多租户下每实例独立库。
- 时间戳一律 UTC；金额用整数最小货币单位（minor unit）+ ISO 4217 币种代码。

## 1. order_intent（订单意向）

| 字段 | 类型 | 说明 |
|---|---|---|
| id | uuid PK | 主键 |
| instance_id | text not null | 部署实例标识（env `INSTANCE_ID`） |
| waba_id | text not null | Meta WABA |
| message_id | text not null | Meta 订单消息 ID |
| from_user_id | text not null | BSUID（身份优先） |
| phone_number | text null | 手机号（兜底联系方式，PII） |
| catalog_id | text null | Meta 目录 ID |
| cart_payload | jsonb not null | Meta 订单消息原始商品行（retailer_id、数量、展示价/币种） |
| meta_currency | text | Meta 展示币种 |
| meta_total | integer | Meta 展示总价（最小单位） |
| recomputed_total | integer null | 服务端重算总价 |
| recomputed_currency | text null | 服务端重算币种 |
| status | text not null | new / cart_created / expired / cancelled / converted / failed |
| cart_id | text null | Medusa Cart ID（T01 核实字段名与类型） |
| order_id | text null | Medusa Order ID（T01 核实） |
| checkout_link_id | uuid null | 结账链接记录（表结构 T01 定） |
| failure_reason | text null | 失败原因码 |
| created_at / updated_at | timestamptz not null | |
| expires_at | timestamptz | 意向过期（默认 30 分钟） |

- 唯一键：`(instance_id, waba_id, message_id)`。
- 索引：`(instance_id, from_user_id, created_at desc)`；`(status, expires_at)`；`(cart_id)`。
- T01 核实：Medusa Cart / Order ID 的实际类型（varchar vs uuid）。

## 2. conversation_cart（会话购物车）

| 字段 | 类型 | 说明 |
|---|---|---|
| id | uuid PK | 主键 |
| instance_id | text not null | 部署实例标识 |
| from_user_id | text not null | BSUID |
| phone_number | text null | 手机号（PII） |
| variant_id | text not null | Medusa variant ID（T01 核实） |
| sku | text null | SKU |
| quantity | integer not null | 数量（>0） |
| last_quoted_price | integer null | 最近展示价（仅展示，继续时重读） |
| currency | text null | 展示币种 |
| created_at / updated_at | timestamptz not null | |
| expires_at | timestamptz not null | 保留 7 天 |

- 唯一键：`(instance_id, from_user_id, variant_id)`（是否加 conversation/thread 维度待 T01 核实 Meta 会话标识）。
- 索引：`(instance_id, from_user_id, expires_at)`。
- 说明：继续购物时重读价格/库存；真正结账才创建 Medusa Cart（30 分钟预占）。

## 3. outbox（出站事件）

| 字段 | 类型 | 说明 |
|---|---|---|
| id | uuid PK | 主键 |
| instance_id | text not null | 部署实例标识 |
| aggregate_type | text not null | 如 order_intent / order |
| aggregate_id | text not null | 聚合 ID |
| event_type | text not null | 如 checkout_link_ready / order_confirmation |
| payload | jsonb not null | 模板变量与上下文 |
| dedupe_key | text not null | 幂等键；模板为 `event_id + recipient` |
| status | text not null | pending / sending / sent / failed / dead |
| attempts | integer not null default 0 | 重试次数 |
| next_attempt_at | timestamptz | 下次重试时间 |
| lease_owner / lease_until | text / timestamptz | 租约防重复发送 |
| last_error | text null | 最后错误 |
| created_at / updated_at / sent_at | timestamptz | |

- 唯一键：`dedupe_key`。
- 索引：`(status, next_attempt_at)`；`(aggregate_type, aggregate_id)`。

## 4. product_retailer_map（目录映射）

| 字段 | 类型 | 说明 |
|---|---|---|
| id | uuid PK | 主键 |
| instance_id | text not null | 部署实例标识 |
| retailer_id | text not null | Meta `product_retailer_id` |
| medusa_variant_id | text not null | Medusa variant ID（T01 核实） |
| sku | text null | SKU |
| created_at / updated_at | timestamptz not null | |

- 唯一键：`(instance_id, retailer_id)`；索引：`(instance_id, sku)`。
- 规则：只允许显式映射，不按标题或价格匹配。

## 5. customer_identity（顾客身份）

| 字段 | 类型 | 说明 |
|---|---|---|
| id | uuid PK | 主键 |
| instance_id | text not null | 部署实例标识 |
| bsuid | text not null | BSUID（身份优先） |
| phone_number | text null | 手机号（PII，兜底） |
| locale | text null | 顾客语言（WhatsApp locale 或历史交互） |
| opt_in_status | text not null | unknown / opted_in / opted_out |
| opt_in_evidence | jsonb null | 时间、来源、文案版本（按 BSUID/手机号） |
| first_seen_at / last_seen_at | timestamptz | |
| created_at / updated_at | timestamptz not null | |

- 唯一键：`(instance_id, bsuid)`；索引：`(instance_id, phone_number)`。
- 说明：共享手机号用 BSUID 区分；无手机号时用 BSUID；不涉及改名。

## 6. PII 字段与保留

- 涉及字段：手机号、收货地址、聊天原文、原始 webhook body。
- 消息原文：30–90 天加密存储（具体天数待定，见 [open-questions.md](open-questions.md) #10）。
- 订单数据：按市场法定保存期。
- 原始 webhook 事件：加密 + 访问受限 + 保留期。
- 日志脱敏；导出/删除流程见 design-backlog P0。

## 7. ER 关系（草案）

```mermaid
erDiagram
    CUSTOMER_IDENTITY ||--o{ ORDER_INTENT : "from_user_id / bsuid"
    CUSTOMER_IDENTITY ||--o{ CONVERSATION_CART : "from_user_id / bsuid"
    ORDER_INTENT ||--o{ OUTBOX : "aggregate_id"
    ORDER_INTENT }o--|| PRODUCT_RETAILER_MAP : "retailer_id"
```

## 8. inbox（入站事件）

| 字段 | 类型 | 说明 |
|---|---|---|
| id | uuid PK | 主键 |
| instance_id | text not null | 部署实例标识 |
| waba_id | text not null | Meta WABA |
| meta_message_id | text not null | Meta 消息 ID |
| event_type | text not null | 如 message / order / status |
| payload | jsonb not null | 原始事件（加密/访问受限，保留期见 PII 规则） |
| received_at | timestamptz not null | 接收时间 |
| processed_at | timestamptz null | 处理完成时间 |
| status | text not null | received / processing / processed / failed |
| attempts | integer not null default 0 | 重试次数 |
| last_error | text null | 最后错误 |

- 唯一键：`meta_message_id`（配合实例校验）；索引：`(instance_id, waba_id, received_at)`、`(status, received_at)`。
- 与 [contracts.md](../engineering/contracts.md) 的事件信封、at-least-once 约定对齐。

## 9. COD 收款状态

| 字段 | 类型 | 说明 |
|---|---|---|
| id | uuid PK | 主键 |
| instance_id | text not null | 部署实例标识 |
| order_id | text not null | Medusa Order ID（T01 核实类型） |
| status | text not null | pending / collected（`cod_collection_status`） |
| amount | integer not null | 收款金额（最小单位） |
| currency | text not null | 币种 |
| collected_at | timestamptz null | 确认收款时间 |
| confirmed_by | text null | 操作者 |
| method | text null | cash / transfer / other |
| evidence_note | text null | 线下凭证备注 |
| created_at / updated_at | timestamptz not null | |

- `cod_collection_status` 与 Medusa `payment_status` 分开，不用 Paid 表示 COD 收款。
- 存储：自有表或 Medusa order metadata（T01 实现时定）。

## 10. 待核实 / 待登记

- Medusa Cart / Order ID 类型与模块表结构（T01 核实）。
- conversation_cart 唯一键是否加 conversation/thread 维度（T01 核实 Meta 会话标识）。
- 结账链接独立表还是并入 order_intent（T01 实现时定）。
- PII 保留期具体天数（待登记 open-questions #10）。
