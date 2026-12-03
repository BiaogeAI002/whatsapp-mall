# WhatsApp 商城（whatsapp-mall）

围绕 WhatsApp 的单租户商城系统。目标是用成熟开源组件快速交付「商品上架 → WhatsApp 内选品/购物车 → 结账页 → 支付 → 发货通知 → 退款/COD」的完整购买链路，架构上预留 silo 多租户演进空间。

> 当前状态：M0 方案 v0.7 + T01 本地验证（2026-12-03）。Compose 栈和最小链路已实跑，Stripe 测试密钥与 Meta 账号仍为外部阻塞；未部署生产、未写正式业务 API。

## 技术基线（已拍板）

- 商城内核：Medusa v2（TypeScript）
- WhatsApp：官方 Cloud API（自研适配器，不用社区 SDK）
- 结账：Next.js 16.5 + Medusa Starter（仅保留 checkout 路由）+ Stripe 官方 provider（Payment Element，卡数据只在 Stripe iframe）；COD 用 Medusa manual payment provider；PayPal 待 T01 核实后再加入
- 订单链路：`order intent → conversation cart → Medusa Cart → 结账页 → Order`；库存预占 30 分钟，与结账链接有效期一致

详见 [docs/adr/ADR-001-stack.md](docs/adr/ADR-001-stack.md)。
实跑结论与阻塞见 [ADR-002](docs/adr/ADR-002-t01-local-validation.md) 和 [T01 证据](docs/evidence/T01/README.md)。

## 当前阶段

- M0 选型与方案（v0.7 + T01 本地验证完成，外部密钥/账号待补）：技术选型已拍板（ADR-001）
- M1 单租户 MVP（未开工）
- M2 多租户升级（未开始）

## 文档导航

完整阅读顺序与文档权责见 [docs/README.md](docs/README.md)。按主题分组：

### 产品与验收

| 文档 | 内容 |
|---|---|
| [docs/product/scope.md](docs/product/scope.md) | MVP 范围 / 明确不做 / 二期 |
| [docs/product/acceptance.md](docs/product/acceptance.md) | 验收标准（AC-WA/ORD/INV/PAY/REF/CUR/ADDR/TPL/MULTI/SEC/QA/I18N） |
| [docs/product/design-backlog.md](docs/product/design-backlog.md) | 设计补齐清单（P0/P1/P2） |
| [docs/product/team-raci.md](docs/product/team-raci.md) | 角色职责与 RACI |
| [docs/product/roadmap.md](docs/product/roadmap.md) | M0/M1/M2 路线图与依赖 |
| [docs/product/risk-register.md](docs/product/risk-register.md) | 风险登记与缓解措施 |
| [docs/product/open-questions.md](docs/product/open-questions.md) | 待拍板 / 待核实事项（唯一登记处） |
| [docs/product/metrics.md](docs/product/metrics.md) | 核心指标定义与报表需求 |

### 架构与技术决策

| 文档 | 内容 |
|---|---|
| [docs/architecture/overview.md](docs/architecture/overview.md) | 角色、流程、系统时序、订单状态机、多租户演进 |
| [docs/architecture/component-map.md](docs/architecture/component-map.md) | 组件、功能与边界速览（组件图、复用/自研/不引入边界） |
| [docs/adr/README.md](docs/adr/README.md) | ADR 索引与新增流程 |
| [docs/adr/ADR-001-stack.md](docs/adr/ADR-001-stack.md) | 技术栈与组件选型（Accepted） |
| [docs/adr/ADR-002-t01-local-validation.md](docs/adr/ADR-002-t01-local-validation.md) | T01 本地实跑结果、证据与阻塞项 |
| [docs/product/data-model.md](docs/product/data-model.md) | 自研表数据模型（order_intent / conversation_cart / outbox 等） |

### WhatsApp 运营与商户

| 文档 | 内容 |
|---|---|
| [docs/product/dialogue-scripts.md](docs/product/dialogue-scripts.md) | 对话状态机、菜单、异常话术 |
| [docs/product/templates.md](docs/product/templates.md) | 5 条 utility 模板与送审 |
| [docs/product/faq.md](docs/product/faq.md) | 顾客/商户 FAQ 与售后政策草案 |
| [docs/product/merchant-sop.md](docs/product/merchant-sop.md) | 商户日常操作手册 |
| [docs/product/merchant-onboarding.md](docs/product/merchant-onboarding.md) | 商户开通流程与脚本清单 |

### 工程与质量

| 文档 | 内容 |
|---|---|
| [docs/engineering/contracts.md](docs/engineering/contracts.md) | OpenAPI、事件、错误码与幂等契约 |
| [docs/engineering/ci-cd.md](docs/engineering/ci-cd.md) | 分支策略、CI 工作流、覆盖率与发布门禁 |
| [docs/engineering/dev-guide.md](docs/engineering/dev-guide.md) | 本地开发环境与命令 |
| [docs/evidence/T01/README.md](docs/evidence/T01/README.md) | T01 Compose、契约与支付链路证据 |
| [docs/product/test-plan.md](docs/product/test-plan.md) | 测试层级、测试替身与必测行为 |
| [docs/product/evidence-index.md](docs/product/evidence-index.md) | AC → 测试证据映射与候选签收 |
| [docs/product/i18n.md](docs/product/i18n.md) | 结账页/模板/商品翻译与 RTL 规范 |

### 部署与运维

| 文档 | 内容 |
|---|---|
| [docs/operations/deployment.md](docs/operations/deployment.md) | 单租户部署、备份、流水线、告警 |
| [docs/operations/environment-matrix.md](docs/operations/environment-matrix.md) | local / staging / prod 环境与凭据对照 |
| [docs/operations/go-live-checklist.md](docs/operations/go-live-checklist.md) | 上线检查清单（含阻塞项） |
| [docs/operations/runbook.md](docs/operations/runbook.md) | 发布、回滚、故障处理与密钥轮换 |
| [docs/operations/observability.md](docs/operations/observability.md) | 日志、指标与告警 |
| [docs/operations/cost-model.md](docs/operations/cost-model.md) | 单均成本模型（待核实估算） |

### 安全与合规

| 文档 | 内容 |
|---|---|
| [docs/security/security-baseline.md](docs/security/security-baseline.md) | 安全基线（AC-SEC 展开） |
| [docs/security/data-retention.md](docs/security/data-retention.md) | PII 分类、保留期、删除/导出 |
| [docs/security/compliance/privacy-policy.md](docs/security/compliance/privacy-policy.md) | 隐私政策模板 |
| [docs/security/compliance/terms-of-service.md](docs/security/compliance/terms-of-service.md) | 服务条款模板 |
| [docs/security/compliance/refund-policy.md](docs/security/compliance/refund-policy.md) | 退款与退货政策模板 |
| [docs/security/compliance/prohibited-goods.md](docs/security/compliance/prohibited-goods.md) | 禁止 / 受限商品清单 |
| [docs/security/compliance/meta-policy-checklist.md](docs/security/compliance/meta-policy-checklist.md) | Meta / WhatsApp 政策合规清单 |
| [docs/security/compliance/dpa.md](docs/security/compliance/dpa.md) | 数据处理协议（DPA）模板 |

## 仓库约定

- `main` 为集成分支；每个角色在独立 worktree 分支 `BiaogeAI002/<role>` 上工作，经 PR 合并
- 契约先行：API 契约先锁定，前端类型由契约生成，不手写重复类型
- 只 `git add` 明确文件；不提交用户未完成的改动
