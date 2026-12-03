# CI/CD 与发布门禁

> 状态：草案，未落地 · v0.7 · 2026-12-03
> 关联：[测试计划](../product/test-plan.md)、[工程契约](contracts.md)、[部署运维](../operations/deployment.md)、[验收标准](../product/acceptance.md)。

## 1. 分支与合并策略

- `main` 为受保护分支，禁止直接 push。
- 功能、修复和文档使用短生命周期分支，例如 `BiaogeAI002/<scope>`。
- 所有变更经 PR 合入；PR 与 commit 必须描述业务目的、风险和验证方式。
- 合并前必须满足必需状态检查、无未解决 review thread、无未处理的高危扫描结果。
- 发布以 `main` 上的不可变 commit SHA 为准，不以本地工作区或浮动分支为准。

## 2. PR 必需工作流

### 2.1 `ci-fast`

目标是快速发现确定性问题，不访问外部业务服务或生产凭证。

```text
pnpm install --frozen-lockfile
pnpm lint
pnpm typecheck
pnpm test:unit
pnpm test:contract
pnpm oas:check
pnpm build
secret scan
dependency and license scan
container/filesystem vulnerability scan
```

要求：

- lockfile 漂移失败；
- OpenAPI 重新生成后出现 diff 失败，除非 PR 同时提交更新后的锁文件和代码生成结果；
- secret scan 发现真实凭证立即失败，测试 fixture 必须使用有明确标识的假值；
- 高危依赖或许可证阻断项失败，例外必须登记负责人、理由和到期时间；
- 首个业务 PR 必须建立这些脚本与检查，不能只建空 workflow。

### 2.2 `ci-integration`

使用真实 PostgreSQL 16 与 Valkey 8，启动锁定的 Medusa 代码和 Fake Provider。

```text
start postgres and valkey
run application migrations
pnpm test:integration
pnpm test:e2e:critical
pnpm test:coverage
collect evidence artifacts
destroy ephemeral services
```

必须覆盖：

- Meta/Stripe 验签、重复和乱序事件；
- Inbox/Outbox、库存预占、支付、退款和 COD；
- 10 并发请求争抢 1 件库存；
- 一条关键结账 E2E；
- AC-QA-03 的自研代码覆盖率阈值。

## 3. 覆盖率门禁落地

### 3.1 统计范围

只统计自研业务代码：

```text
apps/backend/src/modules/*
apps/backend/src/api/*
apps/backend/src/workflows/*
apps/backend/src/subscribers/*
apps/backend/src/jobs/*
apps/storefront/src/*
packages/shared/src/*
```

排除：

- `node_modules`；
- Medusa 上游源码；
- 生成的 OAS 类型和客户端；
- migration 样板与纯声明文件；
- 测试、fixture 和本地脚本。

### 3.2 阈值

| 范围 | 行覆盖 | 分支覆盖 |
|---|---:|---:|
| 全部自研代码 | ≥80% | ≥80% |
| 支付模块 | ≥90% | ≥90% |
| 订单模块 | ≥90% | ≥90% |
| 库存模块 | ≥90% | ≥90% |
| WhatsApp webhook/Inbox/Outbox | ≥90% | ≥90% |

门禁要求：

- 关键目录一经建立，90% 阈值立即生效；
- 模块级阈值不能由其他高覆盖目录平均抵消；
- 降低阈值、扩大排除范围或新增 ignore 必须独立说明并经 QA 复核；
- 覆盖率报告与配置变更随 PR 一起上传；
- 关键状态必须同时有显式断言，覆盖率不作为质量完成的唯一依据。

## 4. OpenAPI 与生成代码门禁

`pnpm oas:check` 至少完成：

1. 使用锁定版本生成 `combined.oas.json`；
2. 校验 OpenAPI；
3. 与仓库锁文件逐字节比较；
4. 重新生成前端 API 类型；
5. 检查生成目录无未提交 diff；
6. 保存 diff、生成日志与校验结果。

禁止在 CI 中使用 `medusa-oas` 的 `--force` 绕过校验。`/store`、`/admin` 与自研 API 的未声明变更都应被发现。

## 5. 数据库迁移门禁

仓库出现自定义迁移后，`ci-integration` 必须执行：

```text
up from previous released schema
down to previous released schema
up again
schema check
```

规则：

- 每次迁移必须能从上一发布版本前进和回退，或明确登记为不可逆例外；
- migration 文件一旦合入 `main` 不再修改，只能追加新 migration；
- 应用启动不自动执行生产迁移；
- 生产发布前先完成数据库快照并只由一个迁移任务执行；
- 迁移测试通过不代表生产可安全 down；数据删除类变更仍以向前修复和快照恢复为主。

## 6. 镜像与供应链

### 6.1 镜像

每个应用生成独立镜像，至少包括 backend、storefront 和需要独立构建的 Admin 产物。

标签规则：

```text
<registry>/<project>/<app>:sha-<full-git-sha>
<registry>/<project>/<app>:release-vX.Y.Z
```

- 部署必须引用不可变 `sha-*` 标签或镜像 digest。
- `latest` 可以作为展示别名，但不得作为部署来源。
- 同一候选 commit 只构建一次，测试通过后按 digest 晋级到 staging/prod。
- 镜像必须附带 SBOM、来源证明（可用时）和扫描结果。

### 6.2 供应链检查

- lockfile 与基础镜像版本可追溯；
- 高危漏洞阻断，例外有负责人和到期日；
- 许可证检查排除 AGPL/fair-code 产品依赖；
- 基础镜像升级必须走同一 PR 和回归门禁；
- 生成物、镜像和 OAS 都不能包含真实密钥。

## 7. 发布流程

### 7.1 候选版本

1. `main` 选定 commit，生成候选版本和不可变镜像；
2. `ci-fast`、`ci-integration`、文档检查全部通过；
3. QA 核对证据索引，确认自动项和人工项状态；
4. 安全检查确认无未处置的高危风险；
5. 部署监控完成 staging 发布、健康检查和迁移验证。

### 7.2 发布审批

生产发布至少需要：

- 架构或技术负责人批准范围；
- QA 对候选 commit 的测试证据签字；
- 安全检查对密钥、依赖和容器结果签字；
- 部署负责人确认备份、迁移和回滚方案；
- 涉及市场、模板或支付时，由对应业务负责人完成人工验收。

批准必须绑定 commit SHA 和镜像 digest，不能只批准分支名或浮动标签。

### 7.3 发布顺序

```text
backup/snapshot
run migration
health check
deploy backend
deploy storefront
smoke test
release event
watch errors and outbox backlog
```

失败时停止晋级并根据快照、迁移和镜像 digest 执行回滚或向前修复。回滚后必须补发发布失败事件。

## 8. 版本、CHANGELOG 与发行说明

- 产品使用 SemVer `MAJOR.MINOR.PATCH`；MVP 可从 `0.y.z` 开始。
- 仓库维护根级 `CHANGELOG.md`，按 Added、Changed、Fixed、Security 分类。
- 行为、配置、API、迁移或部署方式变化必须在 PR 中新增 release note 条目；纯校对文档可不生成条目。
- release tag 命名为 `vX.Y.Z`，tag 只能指向已通过门禁的 `main` commit。
- 发布说明必须写明破坏性变更、迁移步骤、回滚边界和外部配置变化。
- backend、storefront 和 shared 包在 MVP 使用同一个产品版本，避免同次发布版本漂移。

## 9. 必需状态检查

`main` 至少要求以下检查全部成功：

```text
ci-fast
ci-integration
contract-and-generated-code
coverage
security-scans
container-build
docs-links
```

首个业务 PR 可以因尚未建立 migration 而跳过迁移步骤，但 workflow 中必须明确输出 `no custom migrations`，不能静默缺失。

## 10. 待登记事项

- 待登记：正式 registry 路径与镜像保留策略。
- 待登记：`staging`/`production` GitHub Environment 的审批人名单。
- 待登记：release note 采用手工段落还是 Changesets 生成；首个业务 PR 前统一。
