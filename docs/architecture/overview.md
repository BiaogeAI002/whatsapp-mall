# 架构总览

> 状态：讨论稿，未落地 · 版本 v0.6 · 2026-12-03
> 来源：架构主控Coordinator《WhatsApp 商城 — 流程与架构》（v0.4），本文件修订至 v0.6；术语见 [docs/README.md](../README.md)。

## 1. 角色

| 角色 | 说明 |
|---|---|
| 顾客 | 通过 WhatsApp 进入，以手机号 / BSUID 作为身份，无需注册 |
| 商户 | 上架商品、接单、发货、退款；使用 Medusa Admin（中文） |
| 客服（二期） | 购物意图之外的咨询；MVP 只保留「转人工」占位 |
| 平台运营（多租户二期） | 开通、配置、计费；控制面 |

## 2. 顾客购买流程

```mermaid
flowchart TD
    A["入口：wa.me 链接 / 二维码 / 广告 / 商品分享"] --> B["打开 WhatsApp 会话"]
    B --> C{"想做什么"}
    C -->|浏览 / 搜索| D["发送关键词或点菜单"]
    D --> E["系统返回商品列表（交互列表 / 卡片）"]
    E --> F["选择商品与规格 / 数量"]
    C -->|直接问某商品| F
    F --> G["加入会话购物车 conversation cart"]
    G --> H{"继续购物?"}
    H -->|是| E
    H -->|否| I["提交订单意向"]
    I --> J["收到一次性签名结账链接"]
    J --> K["结账页：填地址 + 选配送 + 选支付（Stripe Payment Element）"]
    K --> L{"支付方式"}
    L -->|在线支付| M["Stripe Payment Element（卡数据只在 Stripe iframe；PayPal 待 T01 核实）"]
    L -->|COD 货到付款| N["下单成功，发货后收款"]
    M --> O{"支付结果"}
    O -->|成功| P["模板消息：订单确认"]
    O -->|失败 / 超时| Q["可重试或重发结账链接"]
    N --> P
    P --> R["商户拣货发货"]
    R --> S["模板消息：已发货 + 运单号 / 查询链接"]
    S --> T["顾客收货"]
    T --> U{"售后?"}
    U -->|退款 / 换货| V["客服 / 售后处理，退款走原支付渠道"]
    U -->|完成| W["订单完成"]
```

## 3. 商户操作流程

```mermaid
flowchart TD
    A["登录 Medusa Admin（中文）"] --> B["店铺配置：Region / 币种 / 语言 / 税率 / 运费 / 支付"]
    B --> C["商品上架：分类 / 变体 / SKU / 库存 / 图片 / 多币种价格"]
    C --> D["接收订单"]
    D --> E{"订单状态"}
    E -->|待支付| F["等待支付回调 / 重发结账链接"]
    E -->|已支付| G["拣货打包"]
    E -->|COD| H["直接拣货"]
    G --> I["Admin 填承运商 + 运单号"]
    H --> I
    I --> J["系统发模板消息：已发货"]
    J --> K["订单完成 / 签收"]
    K --> L{"退款?"}
    L -->|是| M["Admin 发起全额 / 部分退款 → 按 AC-REF-02 规则回补 → 通知顾客"]
    L -->|否| N["结束"]
    F -->|超时取消| O["取消订单 → 释放库存"]
    K -->|COD 签收 / 一键确认| P["记录线下收款；妥投 7 天后自动关单（无售后）"]
```

## 4. 系统时序（v0.6）

```mermaid
sequenceDiagram
    autonumber
    participant C as 顾客
    participant WA as WhatsApp Cloud API
    participant GW as WhatsApp 适配器（Medusa module）
    participant M as Medusa 核心
    participant P as 支付服务商（Stripe）
    participant A as 商户（Medusa Admin）

    C->>WA: 发消息 / 点商品 / 加购
    WA->>GW: Webhook（验 X-Hub-Signature-256）
    GW->>GW: 写入 inbox（Meta message ID 去重）→ 立即 200
    GW->>M: 异步重读商品 / 价格 / 库存
    M-->>GW: 当前价格与可售库存
    GW->>GW: 生成 order intent（记录 Meta 原价 vs 重算价）
    GW->>WA: 交互商品消息 / 会话购物车确认
    WA-->>C: 聊天内展示
    C->>GW: 提交订单意向
    GW->>M: 创建 Medusa Cart + 锁定报价 + 预占库存 30 分钟
    M-->>GW: Cart ID
    GW->>WA: 一次性签名结账链接（模板消息）
    WA-->>C: 打开结账页
    C->>M: 结账页填地址 / 配送 / 支付
    M->>P: 创建 payment session（Medusa payment provider）
    P-->>C: Stripe Payment Element（iframe）
    C->>P: 完成支付
    P->>M: 支付 webhook（事件 ID 去重、金额/币种/实例校验）
    M->>M: Cart complete → Order（已支付）
    M->>GW: order.placed / payment captured 事件
    GW->>WA: 订单确认模板（outbox）
    A->>M: 拣货、填运单号、发货
    M->>GW: 订单已发货事件
    GW->>WA: 发货模板（运单号 / 查询链接）
    WA-->>C: 收货通知
```

## 5. 订单状态机（映射 Medusa 原生状态）

```mermaid
stateDiagram-v2
    state "会话购物车" as Cart
    state "结账中" as Checkout
    state "待支付" as PendingPayment
    state "已支付" as Paid
    state "处理中" as Processing
    state "已发货" as Shipped
    state "已签收" as Delivered
    state "已完成" as Completed
    state "已取消" as Canceled
    state "已退款" as Refunded
    state "部分退款" as PartiallyRefunded

    [*] --> Cart
    Cart --> Checkout: 提交订单意向 / 预占库存
    Checkout --> PendingPayment: 生成支付会话
    Checkout --> Processing: COD 订单（manual payment）
    Checkout --> Canceled: 库存不足 / 顾客放弃
    PendingPayment --> Paid: 支付成功
    PendingPayment --> Canceled: 超时未支付（释放库存）
    Paid --> Processing: 商户接单
    Processing --> Shipped: 发货（填运单号）
    Shipped --> Delivered: 承运商签收
    Delivered --> Completed: 订单完成
    Paid --> Refunded: 全额退款
    Paid --> PartiallyRefunded: 部分退款
    Shipped --> Refunded: 发货后退款
    Completed --> Refunded: 售后退款
    Canceled --> [*]
    Completed --> [*]
    Refunded --> [*]
    PartiallyRefunded --> [*]
```

**展示状态 → Medusa 原生字段（枚举待 T01 核实）**

| 展示状态 | Medusa 原生字段 |
|---|---|
| Cart / Checkout | 下单前：conversation cart / Medusa Cart，不是 `order.status` |
| PendingPayment | order 待支付 + payment awaiting |
| Paid | payment captured |
| Processing | payment captured + fulfillment 未发货 |
| Shipped | fulfillment shipped |
| Delivered | fulfillment delivered |
| Completed / Canceled / Refunded | order / payment 对应原生状态 |

> 原生枚举以 T01 核实为准（见 [open-questions.md](../product/open-questions.md) 第 13 项），不确定的标「待核实」，不在文档里编造。

> 状态只做映射，不另造一套：订单状态用 Medusa `order` / `payment` / `fulfillment` 原生状态；COD 收款状态（pending → collected）、售后等内部状态单独建字段。WhatsApp 消息状态（sent / delivered / read / failed）独立，不驱动订单状态。
>
> COD 订单不走 Paid：`Checkout → Processing（manual payment）→ Shipped → Delivered → Completed`；收款状态单独字段 `pending → collected`，签收后 Admin 一键确认（二期接入承运商 API 后可自动）；妥投后 7 天无售后自动关单（可配置）。

## 6. 多租户演进

```mermaid
flowchart LR
    subgraph P1["一期：单租户"]
        C1["顾客 WhatsApp"] --> G1["WhatsApp 适配器"]
        G1 --> M1["Medusa 实例 + 独立库"]
        A1["商户 Admin"] --> M1
        M1 --> PAY1["支付服务商"]
    end
    subgraph P2["二期：多租户 silo"]
        CP["控制面：开通 / 路由 / 计费 / 域名"]
        T1["租户 A：Medusa + 独立库"]
        T2["租户 B：Medusa + 独立库"]
        T3["租户 C：Medusa + 独立库"]
        CP --> T1
        CP --> T2
        CP --> T3
    end
    P1 -->|演进| P2
```

> 一期不建租户模型 / 开通 API / 路由层。tenant 即部署实例标识（env `INSTANCE_ID`），silo 不需要 `tenant_id` 列；第一天只做：配置全走 env、无单租户硬编码、迁移可重复、部署可脚本化。共享缓存/队列的 key 预留实例前缀。

## 7. 关键设计约束（摘要）

- **订单链路**：`order intent → conversation cart → Medusa Cart → 结账页 → Order`；`product_retailer_id` 走显式映射表。背景：2026-11-15 起 Meta 下线 Business App 订单工具，订单由自有系统承接（政策细节待 T01 核实，见 [open-questions.md](../product/open-questions.md) 第 3 项）。
- **幂等与异步**：Inbox 按 Meta message ID 去重、支付回调按 Stripe event ID 去重；订单转换唯一键 `instance_id + waba_id + message_id`；同一 conversation cart 同时只允许一个活跃 order intent / Medusa Cart（详见 [acceptance.md](../product/acceptance.md) AC-WA-05/07）。
- **库存与结账链接**：确认结账时预占库存 30 分钟，与结账链接有效期一致；支付成功但预占已释放时自动重新分配，失败则取消并退款（详见 acceptance AC-INV/PAY）。

完整实现约束见 [ADR-001-stack.md](../adr/ADR-001-stack.md) 第 4 节；验收标准以 [acceptance.md](../product/acceptance.md) 为唯一来源。

## 8. 关联文档

- 范围：[product/scope.md](../product/scope.md)
- 验收：[product/acceptance.md](../product/acceptance.md)
- 选型：[ADR-001-stack.md](../adr/ADR-001-stack.md)
- 部署：[operations/deployment.md](../operations/deployment.md)
- 安全：[security/security-baseline.md](../security/security-baseline.md)
