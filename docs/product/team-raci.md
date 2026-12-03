# 团队角色与 RACI

> 状态：草案，未落地 · v0.7 · 2026-12-03

## 1. 目的

明确本项目组各角色的职责边界与决策权，避免同一件事多人拍板或无人负责。RACI 中每行只有一个 A（最终负责），R（执行）可以是多个角色。

## 2. 角色

| 角色 | 承担者 | 主要职责 |
|---|---|---|
| 组长 / 架构主控 | 架构主控Coordinator | 任务拆解与派发、架构与 ADR 拍板、跨角色协调、对 owner 汇报；争议最终裁决 |
| 后端 | 后端与异步引擎专家Backend Worker | Medusa 内核与自研 whatsapp 模块、订单 / 库存 / 支付 / webhook / Outbox Worker、迁移脚本 |
| 前端 | 前端 Monorepo 专家Frontend Worker | 结账页、Admin 扩展、OAS 生成前端类型、i18n / RTL、移动端浏览器验收 |
| QA | CI 预检与合规审计员QA / Gatekeeper Worker | 验收标准复核、CI 门禁与测试证据、覆盖率、迁移 up / down / up、发布前质量把关 |
| 安全 | 安全检查 | 安全基线与 AC-SEC、密钥 / PII / secret scan、依赖与容器扫描、安全评审 |
| 部署 | 部署监控 | 部署流水线、环境与域名、备份 / 恢复演练、监控告警、发布与回滚 |
| 规格 | 规格起草 | scope / acceptance / design-backlog / open-questions 维护，需求澄清与待定项登记 |
| 文档维护 | 文档维护 | 文档索引、ADR 索引、跨文档一致性核对与报告（默认只报告，不改文件） |

## 3. RACI 矩阵

图例：R = 执行，A = 最终负责（每行仅一个），C = 需咨询，I = 需知会。

| 活动 | 组长 | 后端 | 前端 | QA | 安全 | 部署 | 规格 | 文档维护 |
|---|---|---|---|---|---|---|---|---|
| 产品范围与优先级 | A | C | C | C | C | I | R | I |
| 验收标准（AC） | A | C | C | C | C | I | R | I |
| 架构决策 / ADR | A/R | C | C | C | C | C | C | I |
| 技术实现与代码 | A | R | R | C | C | I | I | I |
| 数据库迁移与回滚 | A | R | I | C | I | C | I | I |
| CI 门禁与测试证据 | A | C | C | R | C | I | I | I |
| 安全基线与 AC-SEC | A | C | C | C | R | C | I | I |
| 部署 / 发布 / 回滚 | A | C | C | C | C | R | I | I |
| 文档索引与一致性核对 | A | C | C | C | C | C | C | R |
| open-questions 登记与闭环 | A | C | C | C | C | C | R | I |

## 4. 协作约定

- 变更走分支 `BiaogeAI002/<role>`，经 PR 合入 `main`；不直接推 `main`。
- 文档状态头统一为「状态 · 版本 · 日期」；当前基线为草案 v0.7（2026-12-03）。
- 文档内容权责以 [docs/README.md](../README.md) 的「文档权责」表为准，本文件补充 RACI 视角。
- 文档维护默认只核对、只报告，不直接改文件；修改由对应维护角色执行，组长授权除外。
- 跨角色有分歧时先找组长；属于业务决策的事项由组长汇总给 owner。

## 5. 相关文件

- 文档导航与术语：[docs/README.md](../README.md)
- ADR 索引与新增流程：[docs/adr/README.md](../adr/README.md)
- 待拍板 / 待核实事项：[product/open-questions.md](open-questions.md)
