# ADR-001：技术栈与组件选型

> 状态：草案，未落地 · v0.7 · 2026-12-03
> 决策：ADR-001 技术选型已由组长拍板（Accepted，2026-12-03）；项目代码未落地。
> 范围：单租户 WhatsApp 商城 MVP，架构预留 silo 多租户。
> 关联：[architecture/overview.md](../architecture/overview.md)（v0.7）、[product/open-questions.md](../product/open-questions.md)（待核实事项）。

## 1. 决策摘要

| 层 | 选定 | 版本策略 | 许可证 | 不选 / 理由 |
|---|---|---|---|---|
| 商城内核 | **Medusa v2** | 锁 2.23.x minor；major 手动升级 | MIT | Saleor 运维/GraphQL 重；Vendure 二开与支付生态成本高；WooCommerce/ShopXO/CRMEB 在 headless、会话购物车、silo 多租户上会变技术债 |
| 语言/运行时 | **TypeScript 5.x + Node.js >=22.22.0（22 LTS）** | Node >=22.22.0；TypeScript 锁 minor | MIT | 不引入第二语言；Medusa/SDK/支付/Admin 全在 TS 侧 |
| 数据库 | **PostgreSQL 16** | 16.x | PostgreSQL License | MySQL 无必要；Medusa 官方主推 PG |
| 缓存/队列 | **Valkey 8**（Redis 兼容，AOF） | 8.x | BSD-3 | Redis 8 转 AGPLv3；Valkey 兼容 ioredis 且许可证干净 |
| 管理端 | **Medusa Admin 内置** | 随 Medusa | MIT | 不自研 Admin；简体中文用社区翻译，扩展可加自定义翻译 |
| 结账页 | **Next.js 16.5 + Medusa Next.js Starter（只保留 checkout 路由）** | Next 16.5.x | MIT | 不自研 Vue 结账页；不把完整 storefront 放 MVP |
| WhatsApp | **官方 Cloud API（Graph API 当前稳定版），自研 `WhatsAppProvider` 直连 REST** | 锁 Graph API 版本 | 平台服务 | 不用 pywa 等社区 SDK；非官方网关（Baileys/Evolution/WAHA）只做内测，不能接客户号码 |
| 支付 | **Stripe 官方 @medusajs/payment-stripe@2.23.1（PaymentIntent + Payment Element）**；PayPal 无官方 v2 包，社区 @alphabite/medusa-paypal@0.2.6（MIT，待 T01 核实）；**COD 用 Medusa manual payment provider** | 锁 provider 版本 | MIT/Apache-2.0 | 不自己写支付状态机；卡数据只在 Stripe iframe；整页 Checkout Session 需自定义 provider，不进 MVP |
| 媒体 | **S3 兼容对象存储 + CDN**（本地 MinIO，生产 Cloudflare R2 / AWS S3） | — | — | WhatsApp 商品图必须公网 HTTPS；不用本地盘 |
| 反向代理 | **Caddy 2** | 2.x | Apache-2.0 | 自动 HTTPS 最简单 |
| 部署 | **Docker Compose（单 VPS）** | — | — | MVP 不上 K8s |
| CI | **GitHub Actions** | — | — | 与现有仓库一致 |
| 测试 | **Jest（Medusa 默认）**；E2E 用 Playwright（二期） | — | MIT | 覆盖率只统计自研粘合代码（≥80%，支付/订单/库存/webhook 关键模块 ≥90%），Medusa 上游不计入分母 |
| 监控 | 结构化 JSON 日志 + **Uptime Kuma**；Prometheus/Grafana 后置 | — | — | MVP 不搞重资产 |
| 包管理 | **pnpm workspace** | — | — | 与前端团队一致 |

## 2. 组件清单（MVP）

### 2.1 后端 / 商城

- `@medusajs/medusa@2.23.x`：商品、变体、库存、订单、支付、履约、Region、Admin API
- `@medusajs/framework`：模块、工作流、订阅者
- `@medusajs/admin-sdk`：Admin 扩展（后续需要时）
- `@medusajs/payment-stripe@2.23.1`（官方 Stripe provider；PaymentIntent + Payment Element）
- PayPal：社区 `@alphabite/medusa-paypal@0.2.6`（MIT），T01 核实成熟度后决定是否进 MVP
- Medusa manual payment provider（COD）
- 自研 `whatsapp` 模块：
  - `WhatsAppProvider`：Cloud API REST 封装（发送文本/交互列表/商品消息/模板，上传媒体）
  - Webhook 入口：`X-Hub-Signature-256` 验签、Inbox 落库、快速 200
  - `order_intent`、`conversation_cart`、`product_retailer_id → variant/SKU` 映射表
  - Outbox 事件 + Outbound Worker（租约、重试、消息状态单调推进）
  - 库存预占过期 Worker（30 分钟）
  - COD 自动关单 Worker（妥投 7 天，可配置）

### 2.2 前端

- `apps/storefront`：Medusa Next.js Starter，MVP 只保留 checkout 路由（地址、配送、支付），不做商品浏览/搜索页
- 管理端直接用 Medusa Admin；简体中文在 Profile 切换
- 多语言：结账页 i18n；商品内容用 Medusa Translation Module（实验特性，MVP 够用）；RTL 进验收清单

### 2.3 基础设施

- `postgres:16-alpine`
- `valkey/valkey:8-alpine`（Redis 兼容，AOF）
- `caddy:2-alpine`
- MinIO（本地开发）/ Cloudflare R2 或 AWS S3（生产）
- GitHub Actions：lint / typecheck / test / 构建镜像 / 迁移 up-down-up / secret scan / 依赖与容器扫描

## 3. 代码结构

```text
whatsapp-mall/
├─ apps/
│  ├─ backend/          # Medusa v2 + 自研 whatsapp 模块
│  └─ storefront/       # Next.js，MVP 仅 checkout
├─ packages/
│  └─ shared/           # 契约类型、常量、错误码
├─ infra/
│  ├─ compose.yml
│  ├─ Caddyfile
│  └─ provision/        # 店铺开通脚本（Region/币种/税/运费/支付/渠道/库位）
├─ docs/
│  ├─ adr/              # 本 ADR
│  └─ architecture/     # 流程图 v0.7
└─ .github/workflows/
```

## 4. 关键约束（写进实现与验收）

1. 支付状态只在 Medusa：网关/适配器不持有支付状态，不直连支付网关。
2. 订单链路：`order_intent → conversation_cart → Medusa Cart → 结账页 → Order`；不用 Draft Order 承载聊天订单。
3. 库存：确认结账时预占 30 分钟，与结账链接有效期一致；支付成功但预占释放时自动重分配，失败自动取消+退款。
4. 幂等：WhatsApp Inbox 以 Meta message ID 去重；订单转换以 `instance_id + waba_id + message_id` 唯一；支付回调以 Stripe event ID 去重并校验金额/币种/实例。同一 conversation cart 同时只允许一个活跃 order intent / Medusa Cart；5 分钟内重复提交返回同一结账链接，取消/过期后才允许新建。
5. 状态：映射 Medusa `order` / `payment` / `fulfillment` 原生状态；COD 用 manual payment provider，订单流 `Checkout → Processing → Shipped → Delivered → Completed`，不用 Paid 表示 COD 收款；收款状态单独字段（pending → collected）；消息状态独立。
6. 多租户：tenant 即部署实例标识（env `INSTANCE_ID`），不是数据库列；一期不建租户模型/控制面；silo 不需要 tenant_id 列；配置走 env，部署脚本化，共享缓存/队列 key 预留实例前缀。
7. 安全：按 AC-SEC 10 条执行；Stripe Payment Element，卡数据只在 Stripe iframe；PCI 等级按 Stripe 问卷确认，不直接宣称 SAQ A。
8. 媒体：商品图 S3 + CDN，公网 HTTPS。
9. 许可证：不引入 AGPL/fair-code 组件作为产品依赖（Typebot、n8n 等只用内部工具，不打包分发）。
10. 版本：lockfile 锁定；Renovate 每周提 PR；major 升级必须过迁移门禁与回归。

## 5. 前后端分离与多租户

**是分离的，而且选 Medusa 的核心原因之一就是它天生 headless。**

三个独立部署物，全部通过 API 咬合：

| 部署物 | 形态 | 对外接口 |
|---|---|---|
| Medusa 后端（含 whatsapp 模块） | Node/TS 服务 | Admin API、Store API、Webhook |
| Medusa Admin | React 单页应用 | 调 Admin API；默认由后端 /app 提供，独立域名需额外配置（待核实） |
| 结账页 | Next.js 应用 | 调 Store API，可独立域名 |

- 业务逻辑、价格、库存、订单、支付状态全部在后端；前端不含业务状态，不直连数据库、不直连支付网关。
- 契约先行：Medusa v2 提供机器可读 Store/Admin OAS 与 `@medusajs/medusa-oas-cli`；锁 Medusa minor，生成 combined OAS（含 src 自有路由）并提交锁文件，CI 重新生成并检查 diff；前端类型从 OAS 生成，`@medusajs/types` 只作补充。
- WhatsApp 适配器是后端模块，不属于前端；这样换通道、加 Worker 不影响前端。

**多租户演进靠 API 边界，不靠前端改代码：**

- silo 方案：每个租户一套 Medusa + 独立库；前端按租户部署或用域名路由到对应租户后端。
- 控制面只负责开通、域名/路由、升级、备份、计费；前端只认自己的 API 地址与配置。
- 租户解析在服务端/边缘（域名 → 实例），前端不传 `tenant_id`；tenant 即实例标识（`INSTANCE_ID`）。
- 对比 WooCommerce 主题这类「前端模板 + 后端同进程」方案：headless + API 让 silo 只是多部署一套，前端配置化即可。

## 6. MVP 明确不做（技术侧，产品范围见 [scope.md](../product/scope.md)）

- 独立 Python/FastAPI 网关
- 整页 Stripe Checkout Session（需自定义 Medusa payment provider 与回调适配，单独工作量）
- Meta Catalog 同步（二期验证）
- WhatsApp Flows（二期）
- 完整网页 storefront / 站内搜索（二期）
- 优惠引擎
- 客服工作台
- 承运商 API 对接（先用 Admin 一键）
- 租户控制面 / 开通 API
- 多商户 marketplace

## 7. 待核实 / 不阻塞

- PayPal：已核实（npm，2026-12-03）无官方 v2 包；社区 `@alphabite/medusa-paypal@0.2.6`（MIT），T01 核实成熟度后再定是否进 MVP。
- 首批上线市场优先级（owner 业务决策）：决定首批支付接入、地址模板、模板送审语言。
- WhatsApp 账号前置周期（Meta 验证、应用审核、生产号码、模板送审）——Day 1 并行推进。

以上均登记在 [open-questions.md](../product/open-questions.md)。

## 8. 组件化边界原则

担心「组件包揽所有功能、牺牲灵活性」是对的。边界规则：**只复用商品化能力，差异化能力自研，框架不替我们定产品范围。**

| 类别 | 内容 | 做法 |
|---|---|---|
| 直接复用（商品化） | 商品/变体/SKU、库存、价格与 Region、税、购物车、订单、支付 provider、履约、Admin、i18n、数据库迁移 | 用 Medusa 原生能力，不自研、不重复造 |
| 自研（差异化/护城河） | WhatsApp 会话与消息编排、conversation cart、order intent、模板与 outbox、COD 自动化、店铺开通脚本、多租户控制面（二期）、成本模型 | 放在自研 module / 独立服务，核心只做扩展点 |
| 明确不引入 | 营销套件（拼团/砍价/分销/直播）、会员积分、页面搭建器、多商户 marketplace、客服工作台、优惠引擎（MVP） | 不进 MVP；需要时单独评估，不因「框架自带」就上 |

**保持灵活性的四个机制：**

1. **扩展点而非改核心**：业务逻辑放自研 module、subscriber、workflow；不改 Medusa 源码，不 fork。
2. **Provider 接口**：支付、WhatsApp、存储、短信都按接口抽象，可替换（Stripe ⇄ 本地 PSP，Cloud API ⇄ 未来其他通道）。
3. **契约先行**：对外以 OAS 为准，前端类型从 OAS 生成；锁 Medusa minor 并提交 OAS 锁文件，CI 重新生成并检查 diff；换实现不改调用方。
4. **数据可迁移**：标准 PostgreSQL；关键状态（order_intent、conversation_cart、outbox）放自有表，不藏在框架私有缓存里。

**治理规则（每个新功能先回答）：**

- 是商品化能力（别人都这么做、无差异）→ 直接复用。
- 是差异化能力（影响体验/成本/多租户）→ 自研，并写清边界。
- 不确定 → 先做 spike，不直接进主线。
- 禁止「框架有就用」；功能范围由 v0.7/MVP 定义，不由框架菜单定义。

**接受的约束：** 采用 Medusa 的 Region / Sales Channel / Stock Location 数据模型约定；需求与模型冲突时，优先调整需求或换实现层，不 fork 核心。多租户走 silo，每租户可独立升级/定制，共享核心代码但不共享数据库，保留灵活性。
