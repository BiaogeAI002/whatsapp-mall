# 文档导航

> 状态：草案，未落地 · v0.7 · 2026-12-03
> 版本说明：v0.7 = v0.6 核心 + 增量包（产品/工程/运维/合规文档）。

## 阅读顺序

### 一、产品与范围

1. [product/scope.md](product/scope.md) — MVP 做什么、不做什么、二期计划
2. [product/acceptance.md](product/acceptance.md) — 验收标准（AC-WA/ORD/INV/PAY/REF/CUR/ADDR/TPL/MULTI/SEC/QA/I18N）
3. [product/design-backlog.md](product/design-backlog.md) — 设计补齐清单（P0/P1/P2）
4. [product/team-raci.md](product/team-raci.md) — 角色职责与 RACI
5. [product/roadmap.md](product/roadmap.md) — M0/M1/M2 路线图与依赖
6. [product/risk-register.md](product/risk-register.md) — 风险登记与缓解措施
7. [product/open-questions.md](product/open-questions.md) — 待拍板 / 待核实事项（唯一登记处）
8. [product/metrics.md](product/metrics.md) — 核心指标定义与报表需求

### 二、架构与技术决策

9. [architecture/overview.md](architecture/overview.md) — 角色、顾客/商户流程、系统时序、订单状态机、多租户演进
10. [architecture/component-map.md](architecture/component-map.md) — 组件、功能与边界速览（组件图、复用/自研/不引入边界、部署边界）
11. [adr/README.md](adr/README.md) — ADR 索引与新增流程
12. [adr/ADR-001-stack.md](adr/ADR-001-stack.md) — 技术栈与组件选型（Accepted）
    - [adr/ADR-002-t01-local-validation.md](adr/ADR-002-t01-local-validation.md) — T01 本地实跑结果、证据和阻塞项
    - [evidence/T01/README.md](evidence/T01/README.md) — 可复现命令与证据索引
13. [product/data-model.md](product/data-model.md) — 自研表数据模型（order_intent / conversation_cart / outbox 等）

### 三、工程与质量

14. [engineering/contracts.md](engineering/contracts.md) — OpenAPI、事件、错误码与幂等契约
15. [engineering/ci-cd.md](engineering/ci-cd.md) — 分支策略、CI 工作流、覆盖率与发布门禁
16. [engineering/dev-guide.md](engineering/dev-guide.md) — 本地开发环境与命令
17. [product/test-plan.md](product/test-plan.md) — 测试层级、测试替身与必测行为
18. [product/evidence-index.md](product/evidence-index.md) — AC → 测试证据映射与候选签收
19. [product/i18n.md](product/i18n.md) — 结账页/模板/商品翻译与 RTL 规范

### 四、WhatsApp 运营与商户

20. [product/dialogue-scripts.md](product/dialogue-scripts.md) — 对话状态机、菜单、异常话术
21. [product/templates.md](product/templates.md) — 5 条 utility 模板与送审
22. [product/faq.md](product/faq.md) — 顾客/商户 FAQ 与售后政策草案
23. [product/merchant-sop.md](product/merchant-sop.md) — 商户日常操作手册
24. [product/merchant-onboarding.md](product/merchant-onboarding.md) — 商户开通流程与脚本清单

### 五、部署与运维

25. [operations/deployment.md](operations/deployment.md) — 单租户部署拓扑、备份、流水线、告警
26. [operations/environment-matrix.md](operations/environment-matrix.md) — local / staging / prod 环境与凭据对照
27. [operations/go-live-checklist.md](operations/go-live-checklist.md) — 上线检查清单（含阻塞项）
28. [operations/runbook.md](operations/runbook.md) — 发布、回滚、故障处理与密钥轮换
29. [operations/observability.md](operations/observability.md) — 日志、指标与告警
30. [operations/cost-model.md](operations/cost-model.md) — 单均成本模型（待核实估算）

### 六、安全与合规

31. [security/security-baseline.md](security/security-baseline.md) — 安全基线（AC-SEC 展开）
32. [security/data-retention.md](security/data-retention.md) — PII 分类、保留期、删除/导出
33. [security/compliance/privacy-policy.md](security/compliance/privacy-policy.md) — 隐私政策模板
34. [security/compliance/terms-of-service.md](security/compliance/terms-of-service.md) — 服务条款模板
35. [security/compliance/refund-policy.md](security/compliance/refund-policy.md) — 退款与退货政策模板
36. [security/compliance/prohibited-goods.md](security/compliance/prohibited-goods.md) — 禁止 / 受限商品清单
37. [security/compliance/meta-policy-checklist.md](security/compliance/meta-policy-checklist.md) — Meta / WhatsApp 政策合规清单
38. [security/compliance/dpa.md](security/compliance/dpa.md) — 数据处理协议（DPA）模板

## 文档权责

| 文档 | 维护 | 复核 / 拍板 |
|---|---|---|
| docs/README.md | 文档维护 | 架构主控Coordinator |
| product/scope.md | 规格起草 | 架构主控Coordinator |
| product/acceptance.md | 规格起草 | QA / Gatekeeper 复核，组长确认 |
| product/design-backlog.md | 规格起草 | 架构主控Coordinator |
| product/team-raci.md | 文档维护 | 架构主控Coordinator |
| product/roadmap.md | 规格起草 | 架构主控Coordinator |
| product/risk-register.md | 规格起草 | 架构主控Coordinator |
| product/open-questions.md | 全员提交 | 架构主控Coordinator 汇总，owner 决策 |
| product/metrics.md | 规格起草 | 架构主控Coordinator |
| product/data-model.md | 后端 Worker | 架构主控Coordinator |
| architecture/overview.md | 架构主控Coordinator | 前端、后端代表复核 |
| architecture/component-map.md | 架构主控Coordinator | 组长 |
| adr/README.md | 架构主控Coordinator | 组长 |
| adr/ADR-001-stack.md | 架构主控Coordinator | 组长拍板（Accepted） |
| adr/ADR-002-t01-local-validation.md | 后端 Worker | QA 复核，组长确认 |
| engineering/contracts.md | 后端 Worker | QA、前端复核 |
| engineering/ci-cd.md | QA / Gatekeeper | 部署监控、组长 |
| engineering/dev-guide.md | 后端 Worker | 前端、QA 复核 |
| product/test-plan.md | QA / Gatekeeper | 架构主控Coordinator |
| product/evidence-index.md | QA / Gatekeeper | 架构主控Coordinator |
| product/i18n.md | 前端 Worker | 架构主控Coordinator |
| product/dialogue-scripts.md | 规格起草 | 架构主控Coordinator |
| product/templates.md | 规格起草 | 架构主控Coordinator |
| product/faq.md | 规格起草 | 架构主控Coordinator |
| product/merchant-sop.md | 规格起草 | 架构主控Coordinator |
| product/merchant-onboarding.md | 部署监控 | 架构主控Coordinator |
| operations/deployment.md | 部署监控 | 架构主控Coordinator |
| operations/environment-matrix.md | 部署监控 | 架构主控Coordinator |
| operations/go-live-checklist.md | 部署监控、QA | 架构主控Coordinator |
| operations/runbook.md | 部署监控 | 架构主控Coordinator |
| operations/observability.md | 部署监控 | 架构主控Coordinator |
| operations/cost-model.md | 部署监控 | 架构主控Coordinator |
| security/security-baseline.md | 安全检查 | 架构主控Coordinator |
| security/data-retention.md | 安全检查 | 法务 / owner 审核 |
| security/compliance/privacy-policy.md | 安全检查 | 法务 / owner 审核 |
| security/compliance/terms-of-service.md | 安全检查 | 法务 / owner 审核 |
| security/compliance/refund-policy.md | 安全检查 | 法务 / owner 审核 |
| security/compliance/prohibited-goods.md | 安全检查 | 法务 / owner 审核 |
| security/compliance/meta-policy-checklist.md | 安全检查 | 法务 / owner 审核 |
| security/compliance/dpa.md | 安全检查 | 法务 / owner 审核 |

## 状态标记

- **草案（未落地）**：方向已讨论，未拍板或未实现
- **已确认**：组长拍板或 owner 决策，已写入文档
- **待核实**：事实或外部依赖尚未确认，统一登记在 open-questions
- **需法务 / owner 审核**：合规类草案，正式发布前必须完成审核

## 统一术语

| 术语 | 英文 | 定义 |
|---|---|---|
| 实例 | instance | 一套部署 = 一个实例标识（env `INSTANCE_ID`）；silo 多租户下每租户一个实例，不是数据库列 |
| 订单意向 | order intent | WhatsApp 订单消息解析出的购买意向，不是正式订单；唯一键 `instance_id + waba_id + message_id`，记录 Meta 原始价与服务端重算价 |
| 会话购物车 | conversation cart | 聊天内购物车，按「实例 + 号码/BSUID + variant + 数量」维护并带过期；不是 Medusa Cart |
| 购物车 | Cart（Medusa Cart） | 顾客提交订单意向后创建的 Medusa 原生购物车，锁定报价并预占库存 |
| 订单 | Order（Medusa Order） | 结账完成（在线支付成功或 COD 下单）后由 Cart complete 生成的正式订单 |
| 区域 | Region | Medusa 区域模型，决定币种、税率、支付与配送可用性 |
| WABA | WhatsApp Business Account | Meta 商务账号；账号解析与模板都挂在 WABA 下 |
| BSUID | business-scoped user ID | WhatsApp 用户在该商务账号下的用户 ID，与手机号一起作为顾客身份 |
| 结账页 | checkout page | 我们的 Next.js 结账页；Stripe 支付用 Payment Element（iframe），卡数据只在 Stripe iframe |
| 结账链接 | checkout link | 一次性签名链接，打开结账页；有效期 30 分钟，与库存预占一致；全文统一用「结账链接」 |
| 模板消息 | template message | 经 Meta 预审核的消息模板；24 小时会话窗口外的唯一主动通知方式 |
| COD | cash on delivery | 货到付款，通过 Medusa manual payment provider 管理 |

> 写作约定：订单相关状态一律使用 Medusa 原生 `order` / `payment` / `fulfillment` 术语；WhatsApp 消息状态（sent / delivered / read / failed）与订单状态分开描述，不互相驱动。
