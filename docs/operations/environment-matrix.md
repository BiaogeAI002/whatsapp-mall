# 环境对照表（Environment Matrix）

> 状态：草案，未落地 · 版本 v0.7 · 2026-12-03
> 关联：[deployment.md](deployment.md)、[runbook.md](runbook.md)、[go-live-checklist.md](go-live-checklist.md)、[ADR-001-stack.md](../adr/ADR-001-stack.md)
> 目的：把所有"哪个环境用哪套凭据、域名、数据"写成一张可核对的表，杜绝凭据串用。

## 1. 环境定义

| 环境 | 用途 | 部署形态 | 数据 | 谁能操作 |
|---|---|---|---|---|
| local | 本地开发 | 开发者本机 Compose（MinIO 本地） | 虚构数据 | 开发/后端/前端 |
| staging | 集成验收、发布前冒烟 | 同一台生产 VPS 的独立 Compose 项目（独立库 / Valkey / 卷 / 凭据 + 资源限额） | 测试数据，可重置 | 部署监控 + QA |
| prod | 生产 | 生产 VPS Compose 项目 | 真实顾客数据 | 部署监控（部署），组长（发布审批） |

硬规则：

- **staging 与 prod 绝不共用 WABA、生产号码、Stripe 账户或密钥**。staging 用测试号 + Stripe test mode；测试消息不得发往真实顾客，避免拉低生产号码的模板质量评级。
- 三个环境使用独立的 `INSTANCE_ID`、数据库、Valkey 实例与对象存储桶/前缀。
- 任何环境变量不得写死在镜像里；staging 与 prod 各自维护 env 文件（不入库），模板见 `infra/env/.env.example`（待建）。

## 2. 对照表（待实测后填写具体值）

| 配置项 | local | staging | prod |
|---|---|---|---|
| 域名（结账页） | `http://localhost:8000` | `staging.<主域>`（待定） | `<主域>`（待定） |
| 域名（后端 API） | `http://localhost:9000` | `api.staging.<主域>`（待定） | `api.<主域>`（待定） |
| 域名（Admin） | `http://localhost:9000/app` | `admin.staging.<主域>`（待定） | `admin.<主域>`（待定，见 open-questions #11） |
| `INSTANCE_ID` | `local` | `staging-01` | `prod-01`（silo 多租户下每租户一个实例 ID） |
| WABA | 无 / Meta 测试号 | Meta 测试号（仅已验证号码） | 生产 WABA |
| WhatsApp 生产号码 | 无 | 测试号码 | 生产号码 |
| Meta App | 测试应用 | 同一应用（测试模式） | 同一应用（生产模式） |
| Stripe 模式 | test | test mode | live mode |
| Stripe 密钥 | test 密钥 | staging 专用 test 密钥（restricted） | 生产 restricted key |
| Stripe webhook secret | 本地转发 | staging 端点 secret | 生产端点 secret |
| 数据库 | 本地 `postgres:16-alpine` | 独立实例（同机不同容器/卷） | 生产实例 |
| Valkey | 本地 `valkey:8-alpine` | 独立实例（AOF 开） | 生产实例（AOF 开） |
| 对象存储 | MinIO | 独立桶或前缀（R2/S3） | 生产桶（R2/S3） |
| 备份 | 无 | 每日快照（可关闭） | 每日 `pg_dump` + 异地加密 |
| 监控 | 无 | Uptime Kuma 拨测 staging 入口 | Uptime Kuma 生产拨测 + 全量告警 |
| 发布触发 | 手动 | main 绿自动部署 | 组长审批后手动触发 |

## 3. 凭据清单（只列位置与负责人，不记录明文）

| 凭据 | 用途 | 存放位置 | 轮换周期（建议） |
|---|---|---|---|
| Meta App Secret | webhook 验签 | staging / prod env | 泄露时立即轮换；常规 180 天 |
| Meta System User Token | 调 Cloud API | staging / prod env（最小权限绑 WABA） | 90 天 |
| Meta verify token | webhook 校验握手 | staging / prod env | 180 天 |
| Stripe restricted key | 支付 API | staging / prod env | 90 天 |
| Stripe webhook secret | 回调验签 | staging / prod env | 随端点重建轮换 |
| 数据库密码 | PG 访问 | env / secret manager | 180 天 |
| JWT / session secret | 会话签名 | env / secret manager | 90 天 |
| S3/R2 密钥 | 对象存储 | env / secret manager | 180 天 |
| 备份加密密钥 | 备份加解密 | 独立保管（不在备份旁） | 360 天 |

## 4. 环境隔离核对（发布前检查）

1. `INSTANCE_ID`、数据库 URL、Valkey URL 三个值在 staging 与 prod 不相同。
2. Stripe 密钥模式与域名匹配（prod 域名绝不使用 `sk_test_`；staging 绝不使用 live 密钥）。
3. WhatsApp webhook 回调地址指向各自环境，验签 secret 与环境匹配。
4. 对象存储桶/前缀分开，staging 不得写入生产桶。
5. 备份任务只跑在 prod（staging 可选快照），且写入 staging 之外的存储位置。

## 5. 状态

本文件为草案：域名、号码、实例 ID 等具体值待环境建立后回填；`infra/env/.env.example` 待创建。
