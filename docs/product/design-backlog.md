# 设计补齐清单（design-backlog）

> 状态：草案，未落地 · v0.7 · 2026-12-03
> 来源：design backlog 讨论（各组结论汇总）。P0 = 动工前必须；P1 = MVP 内可补；P2 = 二期。

## P0（动工前必须补）

1. **客户身份模型**：BSUID 优先、手机号兜底；与 order intent 关联；覆盖共享号码/无手机号场景；聊天「我的订单」tokenized 页面放 P1。
2. **WhatsApp 对话状态机**：IDLE → 浏览/搜索 → 商品详情 → 购物车 → 订单确认 → 结账链接已发 → 已支付/COD/已过期；另设 `waiting_human`。入口菜单固定（浏览分类、关键词搜索、查看购物车、继续结账、转人工）；列表分页；覆盖旧按钮、重复点击、乱序事件、下架、改价、缺货、链接过期、重复支付、已取消订单。conversation_cart 保留 7 天，继续时重读价格/库存；真正结账才建 Medusa Cart + 30 分钟预占。
3. **5 条 utility 模板**：`checkout_link_ready`、`order_confirmation`、`order_shipped`、`refund_processed`、`cod_payment_confirmed`；逐语言审批；发送幂等键 `event_id + recipient`；变量不含完整地址、支付凭证、内部密钥；营销模板与交易模板分开。
4. **Admin 运营最小集**：Order Intent 列表/详情（状态、来源号码、商品、Meta 展示价 vs 服务端重算价、失败原因、Cart/Order 关联；重试建 Cart、重发结账链接、取消、标记人工处理）；Outbox 健康页（待发送、失败、积压、重试）；订单详情 WhatsApp 来源摘要；人工动作写操作者与审计。
5. **opt-in/opt-out + PII**：opt-in 证据（时间、来源、文案版本，按 BSUID/手机号）；STOP 等关键词自动识别、立即生效、可审计；消息原文 30–90 天加密存储，订单按法定保存期；原始 webhook 事件加密 + 访问受限 + 保留期；隐私政策上线前。
6. **Admin 安全三项**：登录限流 + 失败锁定；Session 短 TTL + Secure/HttpOnly/SameSite；敏感动作审计（改价/退款/取消/重发链接/改地址/录运单/COD 收款：谁、何时、改前改后、来源 IP）。
7. **密钥清单与门禁**：Meta App Secret / System User Token / verify token、Stripe 密钥 + webhook secret、DB 密码、JWT/session secret、S3 密钥；全部 env 注入；secret/dependency/image scanning 门禁；测试/生产分离；最小权限（Meta token 绑 WABA、Stripe restricted key）。
8. **测试骨架与证据**：FakeWhatsAppProvider（合法 `X-Hub-Signature-256` fixture、捕获出站）+ FakePaymentProvider（成功/失败/重复/迟到回调/退款）；真实 PostgreSQL + Valkey 集成测试（Inbox 去重、Outbox 租约重试、order_intent 幂等、状态单调、30 分钟 TTL、10 并发抢 1 件、重复/过期支付与退款）；时间可注入；AC→test ID→fixture/人工项映射；manifest/JUnit/lcov/OpenAPI diff/trace/脱敏日志，目录 `artifacts/verification/<sha>/`；覆盖率自研行/分支 ≥80%，支付/订单/库存/webhook ≥90%；首批代码 PR 的 CI 门禁按 QA 清单（install/lint/typecheck/build、单测+provider 契约、集成、OAS 快照与类型漂移、secret/依赖/容器扫描、镜像构建、迁移 up/down/up）。
9. **前端结账页骨架**：购物车确认 → 地址 → 配送 → 支付 → 结果；签名短时效 token 无登录结账；错误态全覆盖（链接过期、价格/库存已变、支付失败、重复提交）；移动端/WhatsApp 内置浏览器真机验收；地址在我们页面，Stripe 只做支付。
10. **商品消息格式约束**：列表 10 行、行标题 24 字、描述 72 字、按钮 20 字；变体分步（商品→变体→数量）；分类最多两级；翻页规则；图片公网 HTTPS；售罄展示；商品字段录入规范（小语种截断风险）。
11. **前端错误码目录**：结账页/WhatsApp 话术/Admin 共用；OpenAPI 生成前端类型。
12. **税务/收据**：MVP 含税价 + Region 单税率；订单收据（不承诺各市场法定发票）；按币种最小单位舍入；退款按含税金额比例冲减；商品税类字段预留不启用；法定发票/多税率/价外税/credit note 二期。
13. **退款/退货 MVP**：顾客发「退款/售后」→ 固定话术 + 转人工占位；Admin 操作；单商户无多级审批；退款权限 + 审计；MVP 只做按商品部分退款（Medusa refund items）；退货入库触发回补；COD 线下退款记录；退款处理/完成模板通知；按金额部分退款 P1。
14. **部署 P0**：staging 同 VPS 独立 Compose（独立库/Valkey/凭据/卷 + 资源限额），与 prod 不共用 WABA/Stripe；域名/SSL；发布回滚 + 迁移前 DB 快照；每日备份 + 季度恢复演练；监控面板（存活/5xx/支付回调/WhatsApp webhook/outbox 堆积/库存过期/磁盘/SSL/备份）；部署事件通道（GitHub Actions→Orca CLI，fallback Orca webhook）。

## P1（MVP 内边做边定）

- **前端**：地址字段模板/RTL 全量走查；聊天「我的订单」+ tokenized 订单状态页；地址簿；Admin 扩展实现（Medusa Admin widget/route + @medusajs/ui，自带 zhCN/en 翻译，不 fork）；Admin 手机端关键路径走查。
- **安全**：MFA（反代层补）；多角色（MVP 单角色可接受）；轮换 runbook；PII 删除/导出；隐私政策页；opt-in 记录与 STOP 自动化测试；PII 日志脱敏抽查。
- **支付**：每日双向对账（PaymentIntent/Charge/Refund vs Medusa transaction）；按金额部分退款；原因/备注；退货入库界面。
- **模板/运营**：模板状态台账；WABA 质量评级/限额告警。
- **多语言**：商品多语言字段与翻译流程（Medusa Translation Module 实验特性或自建翻译表，锁版本 + 读取层抽象）；AI 辅助翻译；术语表。
- **测试**：Playwright 结账冒烟（含简中和一个 RTL 页面）；测试 WABA/Stripe test mode 真实沙箱冒烟。

## P2（二期）

- Flows 采地址、Catalog 同步、客服台、多租户 silo 验收、自动拒付处理、WAF/渗透测试、翻译审校工作台、报表与成本模型（成本模型 T01 先出估算）。
