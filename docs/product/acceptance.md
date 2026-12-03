# 验收标准（AC 清单）

> 状态：草案，未落地 · v0.7 · 2026-12-03
> 约定：每条 AC 需有可复现证据（自动化测试或手工步骤记录），随交付一起提交；未确认项标注「待定」并登记在 [open-questions.md](open-questions.md)。

## A. WhatsApp 入口与商品呈现（AC-WA）

- **AC-WA-01** 顾客通过 wa.me 链接 / 二维码打开会话，发送关键词或点分类菜单，可获得商品列表（交互列表或卡片）。
- **AC-WA-02** 聊天内关键词搜索返回匹配商品；无结果时给出兜底提示（MVP 检索 = 关键词 + 分类菜单，网页搜索不在范围）。
- **AC-WA-03** 商品消息中的价格、币种、可售状态来自服务端实时数据；售罄商品不可加入购物车。
- **AC-WA-04** 会话购物车按「实例 + 号码/BSUID」隔离并有过期时间；支持加购、改数量、删除。
- **AC-WA-05** 顾客提交购物车后生成 order intent（唯一键 `instance_id + waba_id + message_id`），记录 Meta 原始价与服务端重算价。
- **AC-WA-06** order intent 创建 Medusa Cart（锁定报价、预占库存 30 分钟），并发出一次性签名结账链接（模板消息）。
- **AC-WA-07** 同一 conversation cart 同时只允许一个活跃 order intent / Medusa Cart；5 分钟内重复提交返回同一结账链接；取消/过期后才允许新建（幂等）。

## B. 订单与状态（AC-ORD）

- **AC-ORD-01** 结账完成后 Cart complete 生成 Order；订单包含商品行、数量、单价、币种、运费、税、收货地址。
- **AC-ORD-02** 订单状态只映射 Medusa 原生 `order` / `payment` / `fulfillment` 状态，不另造状态机；COD 收款状态（pending → collected）、售后等内部状态单独建字段。
- **AC-ORD-03** 待支付超时或顾客放弃 → 取消订单 → 释放库存预占。
- **AC-ORD-04** Admin 填写承运商 + 运单号后订单进入已发货，顾客收到含运单号/查询链接的模板消息。
- **AC-ORD-05** WhatsApp 消息状态 sent → delivered → read 单调推进；`failed` 不被较早状态覆盖；消息状态不驱动订单状态。

## C. 库存（AC-INV）

- **AC-INV-01** 确认结账时预占库存 30 分钟，与结账链接有效期一致。
- **AC-INV-02** 超时未支付自动释放预占。
- **AC-INV-03** 并发 10 单抢 1 件库存，仅 1 单成功（不超卖），需测试证据。
- **AC-INV-04** 支付成功但预占已释放时，自动重新分配库存；分配失败自动取消并退款。
- **AC-INV-05** 退款库存回补按 AC-REF-02 的五条规则执行（唯一来源：AC-REF-02）。

## D. 支付（AC-PAY）

- **AC-PAY-01** 在线支付走 Medusa 官方 Stripe provider + Payment Element（MVP 必选），卡数据只在 Stripe iframe；PCI 等级按 Stripe 问卷确认，不直接宣称 SAQ A；整页 Checkout Session 需自定义 Medusa payment provider 与回调适配，作为单独工作量，不进 MVP；PayPal 待 T01 核实后决定是否进 MVP。
- **AC-PAY-02** 支付回调校验金额、币种、实例、订单关联，全部一致才将订单置为已支付。
- **AC-PAY-03** 同一支付事件（Stripe event ID）重复投递不重复变更订单（幂等）。
- **AC-PAY-04** 结账链接绑定唯一订单 + 不可猜 token；有效期 30 分钟（与库存预占一致），支付成功后失效；过期可重发。
- **AC-PAY-05** 结账链接异常分支的预期结果：转发他人支付——支付可完成，订单归属原顾客（MVP 接受，记录风险）；重复支付——PSP 幂等，若发生二次扣款自动退款；支付成功但订单已取消/已退款——自动退款并告警。
- **AC-PAY-06** COD 订单使用 Medusa manual payment provider，状态流 Checkout → Processing → Shipped → Delivered → Completed，不用 Paid 表示 COD 收款；收款状态单独字段 pending → collected，签收后 Admin 一键确认（二期接入承运商 API 后可自动）；妥投后 7 天无售后自动关单（可配置）。
- **AC-PAY-07** 支付失败或超时，顾客可重试或由商户重发结账链接。

## E. 退款（AC-REF）

- **AC-REF-01** Admin 发起全额退款 → 原支付渠道退款成功 → 订单 Refunded → 顾客收到通知 → 按 AC-REF-02 的五条规则回补。
- **AC-REF-02** 支持部分退款：MVP 只做按商品部分退款（Medusa refund items）→ 订单 PartiallyRefunded → 通知顾客；按金额部分退款 P1。库存回补规则（按商品）：未发货全额退款全部回补；已发货全额退款收到退货后回补（Admin 标记退货入库）；按商品部分退款且退货回补对应商品；COD 退款线下记录，回补规则同上；P1 按金额部分退款且不退货不回补。
- **AC-REF-03** 在线退款必发模板通知；COD 退款走线下流程，Admin 记录退款结果并更新状态（通知方式 TBD）。
- **AC-REF-04** 退款操作幂等；退款金额不可超过已支付金额。

## F. 多币种（AC-CUR）

- **AC-CUR-01** 同一商品可配置多币种价格（Medusa Region 定价）。
- **AC-CUR-02** 订单币种由顾客所选 Region/市场决定，展示金额与结算金额一致。
- **AC-CUR-03** PSP 收款币种与订单币种一致；不支持的币种明确报错。
- **AC-CUR-04** 价格按区域格式化（货币符号、小数位）正确展示。

## G. 地址与配送（AC-ADDR）

- **AC-ADDR-01** 结账页采集收货地址：姓名、电话、国家、城市、详细地址、邮编（按国家必填）。
- **AC-ADDR-02** 不支持配送的国家/地区明确提示并阻止下单。
- **AC-ADDR-03** 按 Region 提供配送选项与运费；订单总额包含运费。
- **AC-ADDR-04** MVP 采用含税价展示 + 单税率/Region，税率在结账页与订单中展示；多税率、价外税二期。
- **AC-ADDR-05** 不同国家的地址字段模板（州/省、邮编格式）待首批市场确定后补齐（见 open-questions）。

## H. 模板消息与合规（AC-TPL）

- **AC-TPL-01** 24 小时窗口外主动通知必须使用已审核模板。
- **AC-TPL-02** 24 小时会话窗口内允许会话消息（可不用模板）。

> 结账链接通常在窗口内，可用普通消息，省模板费（关联成本模型，open-questions #7）。
- **AC-TPL-03** 模板按顾客语言发送；模板逐语言送审（前置工作，见 open-questions）。
- **AC-TPL-04** 营销类模板需顾客 opt-in；PII 最小化采集。

## I. 多租户预留（AC-MULTI）

- **AC-MULTI-01** 一期不建租户模型/控制面；配置全走 env；无单租户硬编码。
- **AC-MULTI-02** 实例级配置由服务端通过 WABA / phone number ID 解析到 instance（env `INSTANCE_ID`）；共享缓存/队列 key 预留实例前缀；跨实例访问返回 403/404。
- **AC-MULTI-03** 店铺开通（Region/币种/税/运费/渠道/库位/支付）脚本可重复执行。

## J. 安全（AC-SEC，展开见 [security-baseline.md](../security/security-baseline.md)）

- **AC-SEC-01** 全站 HTTPS + HSTS。
- **AC-SEC-02** Stripe Payment Element，无卡数据（PCI 等级按 Stripe 问卷确认）。
- **AC-SEC-03** Webhook 验签 + 幂等 + 异步处理。
- **AC-SEC-04** 金额服务端重算并与 PSP 核对。
- **AC-SEC-05** Admin 走 HTTPS，前置反代认证（Cloudflare Access 或等价，邮箱 OTP/MFA）+ 强口令 + 登录限流/锁定 + 审计日志；不引入企业版 RBAC/OIDC。
- **AC-SEC-06** 密钥不入库 + CI secret scan。
- **AC-SEC-07** PII 日志脱敏 + 保留期。
- **AC-SEC-08** 实例级配置只由服务端解析（WABA / phone number ID 映射到 instance），跨实例访问必须 403/404。
- **AC-SEC-09** 依赖 / 容器扫描进门禁。
- **AC-SEC-10** 备份加密 + 至少一次恢复演练。

## K. 质量与交付门禁（AC-QA）

- **AC-QA-01** lint / typecheck / test 全绿；secret scan、依赖扫描、容器扫描进门禁。
- **AC-QA-02** 数据库迁移 up / down / up 通过。
- **AC-QA-03** 覆盖率只统计自研粘合代码，Medusa 上游不计入分母；门槛：自研粘合代码 ≥80%，支付、订单、库存、webhook 关键模块 ≥90%；QA 可微调但不得低于 80%。
- **AC-QA-04** 契约先行：Medusa v2 提供机器可读 Store/Admin OAS 与 @medusajs/medusa-oas-cli；锁 Medusa minor，在仓库根执行 `npx medusa-oas oas --type combined --paths ./apps/backend/src --out-dir ./apps/backend/oas` 生成 combined OAS 并提交锁文件；CI 重新生成并检查 diff；前端类型从 OAS 生成，@medusajs/types 只作补充。
- **AC-QA-05** 契约锁定：错误格式统一 `code` / `message_key` / `retryable` / `correlation_id`；写接口带 `Idempotency-Key`；Meta/Stripe webhook 保存版本化 fixture/JSON Schema，转换成内部稳定事件契约。

## L. 多语言与 RTL（AC-I18N）

- **AC-I18N-01** 结账页支持按市场/顾客语言切换，文案无硬编码。
- **AC-I18N-02** RTL 语言（阿拉伯语、希伯来语）结账页布局、表单方向正确。
- **AC-I18N-03** Admin 简体中文可用，商品/订单/发货关键操作文案正确。
