# 文档导航

> 状态：讨论稿，未落地 · 版本 v0.6 · 2026-12-03

## 阅读顺序

1. [product/scope.md](product/scope.md) — 先看 MVP 做什么、不做什么
2. [product/acceptance.md](product/acceptance.md) — 每项能力的可验收标准
3. [product/design-backlog.md](product/design-backlog.md) — 设计补齐清单（P0/P1/P2）
4. [architecture/overview.md](architecture/overview.md) — 顾客/商户流程、系统时序、订单状态机、多租户演进
5. [adr/ADR-001-stack.md](adr/ADR-001-stack.md) — 技术栈、组件清单与组件化边界
6. [adr/ADR-002-t01-local-validation.md](adr/ADR-002-t01-local-validation.md) — T01 本地实跑结果、证据和阻塞项
7. [evidence/T01/README.md](evidence/T01/README.md) — 可复现命令与证据索引
8. [operations/deployment.md](operations/deployment.md) — 单租户部署、备份、流水线、告警
9. [security/security-baseline.md](security/security-baseline.md) — 安全基线（AC-SEC 展开）
10. [product/open-questions.md](product/open-questions.md) — 待拍板 / 待核实事项

## 文档权责

| 文档 | 维护 | 复核 / 拍板 |
|---|---|---|
| product/scope.md | 规格起草 | 架构主控Coordinator |
| product/acceptance.md | 规格起草 | QA / Gatekeeper 复核，组长确认 |
| product/design-backlog.md | 规格起草 | 架构主控Coordinator |
| architecture/overview.md | 架构主控Coordinator | 前端、后端代表复核 |
| adr/ADR-001-stack.md | 架构主控Coordinator | 组长拍板（Accepted） |
| adr/ADR-002-t01-local-validation.md | 后端 Worker | QA 复核，组长确认 |
| operations/deployment.md | 部署监控 | 架构主控Coordinator |
| security/security-baseline.md | 安全检查 | 架构主控Coordinator |
| product/open-questions.md | 全员提交 | 架构主控Coordinator 汇总，owner 决策 |

## 状态标记

- **讨论稿（未落地）**：方向已讨论，未拍板或未实现
- **已确认**：组长拍板或 owner 决策，已写入文档
- **待核实**：事实或外部依赖尚未确认，统一登记在 open-questions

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
