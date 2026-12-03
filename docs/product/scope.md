# MVP 范围

> 状态：讨论稿，未落地 · 版本 v0.6 · 2026-12-03
> 关联：[acceptance.md](acceptance.md)（验收标准）、[open-questions.md](open-questions.md)（待定项）

## 1. 目标与约束

- 单租户 WhatsApp 商城，先快速可用，架构预留 silo 多租户演进。
- 复用成熟开源组件（Medusa v2 + 官方 Cloud API），少写重复功能。
- 面向海外小语种商家的通用商品（非单一品类）；商品上架与支付对接是核心。
- 客服是独立模块，MVP 不含，仅保留「转人工」占位。

## 2. MVP 做什么

| 模块 | 范围 |
|---|---|
| 商品与目录 | Medusa 原生：分类、变体、SKU、库存、图片、多币种价格（Region 定价） |
| WhatsApp 入口 | wa.me 链接 / 二维码 / 广告 / 商品分享进入会话；关键词搜索 + 分类菜单（MVP 检索能力） |
| 聊天购物 | 交互商品消息（列表/卡片）、会话购物车 conversation cart（加购/改数量/删除）、提交订单意向 order intent |
| 结账 | 一次性签名结账链接 → 结账页：填地址、选配送、选支付（Stripe Payment Element） |
| 支付 | Stripe 官方 provider + Payment Element（MVP 必选）；COD 用 Medusa manual payment provider；PayPal 待 T01 核实（见 open-questions） |
| 订单与履约 | 订单管理、取消与库存释放、Admin 填承运商 + 运单号、订单确认/已发货模板消息 |
| 退款与售后 | 全额 / 部分退款、库存回补、顾客通知 |
| 库存 | 确认结账时预占 30 分钟、超时释放、并发不超卖 |
| 商户管理 | Medusa Admin（简体中文）：店铺配置（Region/币种/税率/运费/支付）、商品、订单、发货、退款 |
| 多语言 | Admin 中文；商品内容 / 模板 / 结账页多语种；RTL 进验收 |
| 安全合规 | AC-SEC 10 条（见 [security-baseline.md](../security/security-baseline.md)） |

## 3. 明确不做（MVP 阶段）

- Meta Catalog 同步（商品目录不推送到 Meta，商品展示走自建消息）
- WhatsApp Flows（地址等信息先用结账页采集）
- 完整网页 storefront / 站内搜索页
- 优惠引擎（折扣码、促销规则）
- 客服工作台（仅「转人工」占位）
- 承运商 API 对接（先用 Admin 手动填运单号）
- 租户控制面 / 开通 API（一期单租户）
- 独立 Python/FastAPI 网关（WhatsApp 适配器做进 TS 后端）
- 多商户 marketplace
- 会员积分、拼团/砍价/分销/直播等营销套件、页面搭建器
- 自研 Admin

## 4. 二期计划

- Meta Catalog 同步（官方商城形态）验证与接入
- WhatsApp Flows（聊天内多步表单）
- 完整 storefront / 站内搜索
- 优惠引擎
- 客服工作台（转人工 → 坐席）
- 承运商 API 对接与物流轨迹
- 本地 PSP 增量接入（Paymob / Mercado Pago / Xendit / Razorpay 等）
- 多租户 silo 控制面（开通、路由、计费、升级、备份）
- Playwright E2E、Prometheus/Grafana

## 5. 范围边界原则

功能范围由本文件与 v0.6 定义，不由框架菜单定义。商品化能力直接复用 Medusa；差异化能力（WhatsApp 会话编排、conversation cart、order intent、COD 自动化等）自研；不确定的先做 spike。详见 [ADR-001-stack.md](../adr/ADR-001-stack.md) 第 8 节。
