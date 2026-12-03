# 路线图（草案）

> 状态：草案 · v0.7 · 2026-12-03（未落地）
> 范围：M0 方案 → M1 单租户 MVP → M2 多租户 silo；日期为 TBD，依赖见文末。
> 关联：[scope.md](scope.md)、[design-backlog.md](design-backlog.md)、[acceptance.md](acceptance.md)、[risk-register.md](risk-register.md)

## M0 选型与方案

- **目标**：技术栈与链路落定，关键假设有本地证据。
- **交付**：ADR-001（已拍板）；v0.7 文档集；T01 证据（Medusa 2.23 运行、Cloud API 沙箱、Payment Element、OAS 生成）。
- **owner**：组长（架构主控Coordinator）+ 后端 Worker。
- **退出标准**：
  - ADR 选型与版本基线确认；
  - OAS 生成与前端类型链路可复现；
  - WhatsApp 账号前置已启动（商务验证/号码/模板送审排期）；
  - 文档基线合入 main。

## M1 单租户 MVP

| 阶段 | 内容 | owner | 退出标准 |
|---|---|---|---|
| M1.0 前置 | Meta 账号、Stripe 账号、域名/服务器、首批市场与语言确认 | 组长 + owner | 账号可用；首批市场/语言确定 |
| M1.1 基础设施与 CI | Compose、staging、迁移门禁、CI 扫描与构建 | 部署监控 + QA | staging 可部署；CI 门禁生效 |
| M1.2 WhatsApp 适配器与对话 | webhook Inbox、WhatsAppProvider、对话状态机、5 条模板 | 后端 Worker | 沙箱链路通；模板送审 |
| M1.3 商品与目录 | Medusa Admin 商品/变体/库存/多币种；retailer 映射 | 后端 Worker + 前端 Worker | 商品可在聊天内展示与加购 |
| M1.4 订单链路 | order intent、conversation cart、Medusa Cart、结账链接、30 分钟预占 | 后端 Worker | AC-WA/ORD/INV 通过 |
| M1.5 结账与支付 | 结账页、Payment Element、COD、退款 | 前端 Worker + 后端 Worker | AC-PAY/REF 通过 |
| M1.6 Admin 运营与通知 | Order Intent 运营页、Outbox、发货与模板通知 | 前端 Worker + 后端 Worker | AC-ORD/TPL 通过 |
| M1.7 安全、测试与上线 | AC-SEC、测试骨架与证据、备份/监控、上线检查 | QA + 安全检查 + 部署监控 | AC-SEC 全过；验收证据齐；可回滚 |

- **M1 退出标准**：MVP 范围（scope.md）内 P0 验收项全部通过；生产号码与模板可用；支付与 COD 上线；备份恢复演练完成；无 P0 阻塞。

## M2 多租户 silo

- **内容**：控制面（开通/路由/计费/升级/备份）、租户开通脚本化、Meta Tech Provider / Embedded Signup、按租户滚动升级。
- **退出标准**：第二个租户可通过脚本开通；租户间隔离验收（跨实例 403/404）；升级/备份流程演练通过。

## 依赖与关键路径

| 依赖 | 影响 | 状态 |
|---|---|---|
| Meta 商务验证 / 生产号码 / 模板送审 | 上线关键路径（周计） | 待启动（open-questions #3） |
| 首批市场与语言 | 支付、地址模板、模板语言 | 待 owner 决策（open-questions #1） |
| Stripe 账号与支持市场 | 在线支付 | T01 核实（R-05） |
| 域名 / VPS / 对象存储 | 部署与媒体 | 待准备 |
| 成本模型 | 定价与市场优先级 | T01 产出（open-questions #7） |

## 待核实 / 待登记

- 里程碑日期与人力排期（TBD）。
- M1 各阶段验收证据的存放规范（QA 清单）。
- M2 控制面的技术选型（二期再定）。
