# 部署与运维

> 状态：讨论稿，未落地 · 版本 v0.6 · 2026-12-03
> 关联：[ADR-001-stack.md](../adr/ADR-001-stack.md)（基础设施选型）、[security-baseline.md](../security/security-baseline.md)

## 1. 目标拓扑（单租户）

一台 VPS + Docker Compose：

| 组件 | 镜像 / 形态 | 说明 |
|---|---|---|
| Medusa 后端（含 whatsapp 模块） | 自建镜像（Node >=22.22.0） | Admin API、Store API、WhatsApp webhook |
| 结账页 | 自建镜像（Next.js 16.5.x） | 仅 checkout 路由 |
| Medusa Admin | 随 Medusa 提供 | 默认由后端 /app 提供，独立域名需额外配置（待核实） |
| 数据库 | `postgres:16-alpine` | 业务数据 |
| 缓存/队列 | `valkey/valkey:8-alpine`（Redis 兼容，AOF） | Medusa 事件总线 / outbox 重放 |
| 反向代理 | `caddy:2-alpine` | 自动 HTTPS |
| 媒体 | MinIO（本地开发）/ Cloudflare R2 或 AWS S3（生产） | 商品图公网 HTTPS |
| 监控 | Uptime Kuma | MVP 不搞重资产 |

## 2. 部署流水线

GitHub Actions：

1. lint / typecheck / test / secret scan / 依赖与容器扫描
2. 构建镜像并推送
3. 迁移 up / down / up 门禁
4. 目标机 `compose pull` + `compose up -d`
5. 发布后健康检查

- 数据库迁移作为发布步骤执行，不与应用启动耦合。
- 回滚：保留上一版镜像 tag，回滚即切回上一 tag；迁移的 down 脚本需可用。
- 环境变量与密钥走 env / secret manager，不入库、不进镜像。

## 3. 备份与恢复

- 每日 `pg_dump` + 对象存储（媒体）备份，异地保存一份。
- RPO 24 小时 / RTO 4 小时。
- 定期恢复演练（至少一次，见 AC-SEC-10）。
- 备份文件加密存储。

## 4. 告警最低线

- 服务存活（backend / storefront / web）
- 5xx 错误率
- 支付回调失败
- WhatsApp webhook 失败 / 延迟
- Outbox 堆积
- 磁盘使用 > 80%
- 备份失败
- SSL 证书到期

## 5. 多租户演进

- 从第一天用脚本 / IaC 开通租户（一期只跑一个也这么干）。
- 二期控制面统一开通、升级、备份、监控、计费；silo = 每租户一套 Medusa + 独立库。
- 部署脚本化是硬约束，避免每开一店手工配置。

## 6. 运维注意

- 商品图必须公网 HTTPS 可抓取（WhatsApp 拉取媒体）。
- Stripe Payment Element，卡数据只在 Stripe iframe（见安全基线）。
- 上线前完成 WhatsApp 账号前置（商务验证、号码、模板送审），见 [open-questions.md](../product/open-questions.md) 第 3 项。

## 7. 状态

本文件为讨论稿：当前仓库只有骨架与文档，未部署任何环境；上述拓扑、流水线、告警待评审后落地。
