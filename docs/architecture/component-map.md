# 组件、功能与边界（v0.7 速览）

> 状态：速览稿 · 2026-12-03 · 基于 main 的 v0.7 文档集
> 用途：让 owner 一眼看清「哪些是 Medusa、哪些是我们自研、哪些是外部服务、各自不负责什么」。

## 1. 系统组件图

```mermaid
flowchart LR
    subgraph Customer["顾客侧"]
        C["顾客（WhatsApp）"]
        CB["手机浏览器 / WhatsApp 内置浏览器"]
    end

    subgraph Platform["whatsapp-mall（我们部署）"]
        WA["WhatsApp 适配器（Medusa module）"]
        M["Medusa 核心"]
        SF["结账页（Next.js）"]
        AD["Medusa Admin（中文）"]
        DB[("PostgreSQL 16")]
        KV[("Valkey 8")]
        S3[("S3 / R2 + CDN")]
    end

    subgraph External["外部服务"]
        META["Meta WhatsApp Cloud API"]
        STRIPE["Stripe（PaymentIntent / Payment Element）"]
    end

    C --> META
    META --> WA
    WA --> M
    WA --> KV
    M --> DB
    M --> S3
    WA --> META
    C --> CB
    CB --> SF
    SF --> M
    SF --> STRIPE
    STRIPE --> M
    AD --> M
```

## 2. 边界图：复用 / 自研 / 不引入

```mermaid
flowchart TD
    subgraph Reuse["直接复用（商品化能力）"]
        R1["商品 / 变体 / SKU / 库存 / 价格 / Region / 税"]
        R2["Cart / Order / Payment / Fulfillment"]
        R3["Medusa Admin / i18n / 数据库迁移"]
        R4["官方 Stripe provider（Payment Element）"]
    end

    subgraph Build["自研（差异化）"]
        B1["WhatsApp 适配器 / 对话状态机"]
        B2["Inbox / Outbox / order intent / conversation cart"]
        B3["product_retailer_id → SKU 映射"]
        B4["Webhook 验签 / 幂等 / 模板发送"]
        B5["COD 自动化 / 库存预占"]
        B6["店铺开通脚本 / 多租户控制面（二期）"]
    end

    subgraph Not["明确不引入（MVP）"]
        N1["营销套件 / 会员积分 / 页面搭建器"]
        N2["多商户 marketplace / 客服台"]
        N3["优惠引擎 / Meta Catalog 同步 / WhatsApp Flows"]
        N4["独立 Python 网关 / 承运商 API"]
    end

    Reuse -.复用.-> Build
    Build -.MVP 不做.-> Not
```

## 3. 订单链路与数据边界

```mermaid
flowchart LR
    MSG["WhatsApp 消息 / 购物车"] --> INTENT["order_intent（意向）"]
    INTENT --> CC["conversation_cart（会话购物车）"]
    CC --> CART["Medusa Cart（报价 + 预占 30 分钟）"]
    CART --> CHECKOUT["结账页（地址 / 配送 / Payment Element）"]
    CHECKOUT --> PAY["Stripe PaymentIntent"]
    PAY --> ORDER["Medusa Order"]
    ORDER --> OUTBOX["outbox"]
    OUTBOX --> TPL["WhatsApp 模板通知"]

    INTENT -.我们自有表.-> INTENT
    CC -.我们自有表.-> CC
    CART -.Medusa.-> CART
    ORDER -.Medusa.-> ORDER
    PAY -.Stripe.-> PAY
    TPL -.Meta.-> TPL
```

## 4. 部署边界（单租户）

```mermaid
flowchart TB
    subgraph VPS["单 VPS（Docker Compose）"]
        CADDY["Caddy（自动 HTTPS）"]
        MEDUSA["Medusa + WhatsApp 模块"]
        NEXT["Next.js 结账页"]
        PG["PostgreSQL 16"]
        VK["Valkey 8"]
    end

    R2["S3 / R2 + CDN"]
    META["Meta Cloud API"]
    STRIPE["Stripe"]

    CADDY --> MEDUSA
    CADDY --> NEXT
    MEDUSA --> PG
    MEDUSA --> VK
    MEDUSA --> R2
    MEDUSA --> META
    NEXT --> STRIPE
    MEDUSA --> STRIPE
```

## 5. 组件职责表

| 组件 | 归属 | 负责 | 不负责 |
|---|---|---|---|
| WhatsApp 适配器 | 自研（Medusa module） | 验签、Inbox/Outbox、order intent、conversation cart、SKU 映射、模板发送 | 支付状态、订单状态、商品价格 |
| Medusa 核心 | 复用（Medusa v2） | 商品/变体/库存/价格/Region/税、Cart/Order、Payment、Fulfillment、Admin | 聊天会话、WhatsApp 消息 |
| 结账页 | 复用（Next.js starter 改） | 地址、配送、Payment Element、错误态、多语言/RTL | 商品浏览/搜索（二期） |
| Medusa Admin | 复用 + 扩展 | 商品、订单、发货、退款、COD、order intent/outbox 视图 | 默认展示聊天全文（需权限与审计） |
| Stripe | 外部 | 支付处理、退款、PCI | 订单、库存、物流 |
| Meta Cloud API | 外部 | 消息通道、模板审核、24h 窗口 | 订单、支付、物流 |
| PostgreSQL / Valkey / S3 | 基础设施 | 业务数据、事件总线/缓存、媒体 | — |

## 6. 方向检查（对照 v0.4–v0.6 决策）

- ✅ 技术栈：Medusa 2.23.x、TS 模块化单体、无独立 Python 网关
- ✅ 支付：Stripe Payment Element（不是整页 Checkout）；PCI 按 Stripe 问卷
- ✅ 订单链路：order intent → conversation cart → Medusa Cart → 结账页 → Order
- ✅ 库存 30 分钟、COD 7 天自动关单、silo 多租户方向
- ✅ Catalog / Flows / 网页 storefront / 优惠 / 多商户 / 客服台仍明确不在 MVP
- ⚠️ 一处措辞漂移：`docs/security/compliance/terms-of-service.md:37` 仍写“支付服务商托管收银台”，应改为“Stripe Payment Element（卡数据在 Stripe iframe）”。已列入终检修正。
