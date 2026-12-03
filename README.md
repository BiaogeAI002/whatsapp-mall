# WhatsApp 商城（whatsapp-mall）

围绕 WhatsApp 的单租户商城系统。目标是用成熟开源组件快速交付「商品上架 → WhatsApp 内选品/购物车 → 结账页 → 支付 → 发货通知 → 退款/COD」的完整购买链路，架构上预留 silo 多租户演进空间。

> 当前状态：M0 方案 v0.6 + T01 本地验证（2026-12-03）。Compose 栈和最小链路已实跑，Stripe 测试密钥与 Meta 账号仍为外部阻塞；未部署生产、未写正式业务 API。

## 技术基线（已拍板）

- 商城内核：Medusa v2（TypeScript）
- WhatsApp：官方 Cloud API（自研适配器，不用社区 SDK）
- 结账：Next.js 16.5 + Medusa Starter（仅保留 checkout 路由）+ Stripe 官方 provider（Payment Element，卡数据只在 Stripe iframe）；COD 用 Medusa manual payment provider；PayPal 待 T01 核实后再加入
- 订单链路：`order intent → conversation cart → Medusa Cart → 结账页 → Order`；库存预占 30 分钟，与结账链接有效期一致

详见 [docs/adr/ADR-001-stack.md](docs/adr/ADR-001-stack.md)。
实跑结论与阻塞见 [ADR-002](docs/adr/ADR-002-t01-local-validation.md) 和 [T01 证据](docs/evidence/T01/README.md)。

## 当前阶段

- M0 选型与方案（T01 本地验证完成，外部密钥/账号待补）：技术选型已拍板（ADR-001）
- M1 单租户 MVP（未开工）
- M2 多租户升级（未开始）

## 文档导航

| 文档 | 内容 |
|---|---|
| [docs/README.md](docs/README.md) | 阅读顺序、文档权责、统一术语 |
| [docs/product/scope.md](docs/product/scope.md) | MVP 范围 / 明确不做 / 二期 |
| [docs/product/acceptance.md](docs/product/acceptance.md) | 验收标准（含 AC-SEC 10 条与 COD、退款、库存、多币种、地址） |
| [docs/product/design-backlog.md](docs/product/design-backlog.md) | 设计补齐清单（P0/P1/P2） |
| [docs/architecture/overview.md](docs/architecture/overview.md) | 角色、顾客/商户流程、系统时序、订单状态机、多租户演进 |
| [docs/adr/ADR-001-stack.md](docs/adr/ADR-001-stack.md) | 技术栈与组件选型（含组件化边界原则） |
| [docs/operations/deployment.md](docs/operations/deployment.md) | 单租户部署、备份、流水线、告警 |
| [docs/security/security-baseline.md](docs/security/security-baseline.md) | 安全基线（AC-SEC 展开） |
| [docs/product/open-questions.md](docs/product/open-questions.md) | 待拍板 / 待核实事项 |

## 仓库约定

- `main` 为集成分支；每个角色在独立 worktree 分支 `BiaogeAI002/<role>` 上工作，经 PR 合并
- 契约先行：API 契约先锁定，前端类型由契约生成，不手写重复类型
- 只 `git add` 明确文件；不提交用户未完成的改动
