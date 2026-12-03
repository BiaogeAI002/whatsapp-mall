# ADR 索引与新增流程

> 状态：草案，未落地 · v0.7 · 2026-12-03

## 1. 用途

本目录存放架构决策记录（ADR，Architecture Decision Record）。每份 ADR 只记录一个已做出或待拍板的关键技术决策，说明背景、选项、结论与后果；实现细节放在代码与设计文档里，ADR 不重复描述。

ADR 是决策的长期档案：一旦 Accepted，不直接改写结论；需要变更时新建 ADR，并在旧 ADR 标注 Superseded。

## 2. ADR 索引

| 编号 | 文件 | 决策 | 状态 | 日期 |
|---|---|---|---|---|
| ADR-001 | [ADR-001-stack.md](ADR-001-stack.md) | 技术栈与组件选型（Medusa v2 / TypeScript / PostgreSQL / Valkey / Stripe / 官方 Cloud API） | Accepted | 2026-12-03 |

> 项目整体仍为讨论稿、未落地。ADR-001 的 Accepted 只代表技术选型已拍板，不代表功能已实现。

## 3. 命名与结构

- 文件名：`ADR-NNN-<slug>.md`，NNN 三位递增（ADR-002、ADR-003…），slug 用短横线小写英文。
- 每份 ADR 至少包含：
  1. 标题与状态头（状态、日期、关联文档）
  2. 背景 / 问题
  3. 选项与比较
  4. 决策
  5. 后果（正面、负面、待验证）
  6. 关联文档与证据（spike、测试、T01 证据路径等）

## 4. 状态

| 状态 | 含义 |
|---|---|
| Proposed | 已起草，等待评审 |
| Accepted | 组长拍板，作为实现与验收依据 |
| Rejected | 明确不采用，保留理由避免重复讨论 |
| Superseded | 已被新 ADR 取代，保留原文并指向新 ADR |

## 5. 新增流程

1. **起草**：作者按第 3 节结构新建 `ADR-NNN-<slug>.md`，状态写 Proposed，列清选项、证据与影响面。
2. **评审**：架构主控Coordinator 组织；受影响角色（后端 / 前端 / QA / 安全 / 部署）给意见；涉及安全或合规的必须过安全检查。
3. **拍板**：组长（架构主控Coordinator）确认后改为 Accepted 并写日期；有分歧时由组长决定。
4. **登记**：在本文件第 2 节索引加一行；相关文档（[architecture/overview.md](../architecture/overview.md)、[product/acceptance.md](../product/acceptance.md)、[operations/deployment.md](../operations/deployment.md) 等）同步引用。
5. **变更**：已 Accepted 的 ADR 不直接改结论；新建新 ADR，旧 ADR 状态改 Superseded 并加「Superseded by ADR-NNN」。

## 6. 评审关注点

- 是否与现有 ADR、[architecture/overview.md](../architecture/overview.md)、[product/acceptance.md](../product/acceptance.md) 冲突。
- 是否引入新的外部依赖或许可证风险（AGPL / fair-code 需组长特批）。
- 是否有可复现证据；纯桌面研究不能作为 Accepted 的唯一依据，重大选型需 spike 或 T01 证据。
- 是否影响多租户 silo 演进、契约先行与安全基线。

## 7. 相关文件

- 文档导航与术语：[docs/README.md](../README.md)
- 待核实事项：[product/open-questions.md](../product/open-questions.md)
