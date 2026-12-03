# 可观测性（日志 / 指标 / 告警）

> 状态：草案，未落地 · 版本 v0.7 · 2026-12-03
> 关联：[deployment.md](deployment.md)、[runbook.md](runbook.md)（故障处理步骤）、[security-baseline.md](../security/security-baseline.md)（PII 脱敏）
> 原则：MVP 不搞重资产——结构化日志 + Uptime Kuma + 轻量指标采集；告警先发群/邮件，不上重型告警平台。

## 1. 日志规范

所有服务输出 **JSON 单行日志**（stdout → 容器日志驱动 → 轮转），字段统一：

| 字段 | 说明 | 示例 |
|---|---|---|
| `ts` | ISO8601 时间 | `2026-12-03T10:00:00.123Z` |
| `level` | debug/info/warn/error/fatal | `info` |
| `service` | backend / storefront / worker / caddy | `backend` |
| `instance_id` | 实例标识（env `INSTANCE_ID`） | `prod-01` |
| `request_id` | 请求级追踪 ID（入口生成，透传） | `req_…` |
| `event` | 业务事件名（见下） | `payment_webhook_received` |
| `order_intent_id` / `cart_id` / `order_id` | 关联业务 ID（有则带） | |
| `waba_id` / `phone` | 只记录脱敏值（AC-SEC-07） | `waba_***` / `+86****1234` |
| `latency_ms` | 处理耗时 | `42` |
| `error_code` | 错误码目录中的码（design-backlog P0 #11） | `PAY_AMOUNT_MISMATCH` |
| `retry_count` | 重试次数（worker 用） | `2` |

关键业务事件（必须打点）：

- `whatsapp_webhook_received` / `whatsapp_webhook_rejected`（验签失败）
- `order_intent_created` / `order_intent_failed`
- `cart_created` / `reservation_expired`
- `checkout_link_sent` / `checkout_link_expired`
- `payment_webhook_received` / `payment_webhook_verified` / `payment_mismatch`
- `order_completed` / `order_cancelled`
- `outbox_enqueued` / `outbox_sent` / `outbox_failed`
- `template_sent` / `template_failed`

脱敏与保留：手机号中间位掩码、地址只记摘要；消息原文 30–90 天加密存储（open-questions #10）；原始 webhook 事件加密 + 访问受限 + 保留期（AC-SEC-07、design-backlog P0 #5）。

日志轮转：容器日志驱动限制大小与份数（如 `max-size=50m, max-file=5`），防止磁盘打满。

## 2. 指标（MVP 采集范围）

| 指标 | 说明 | 采集方式 |
|---|---|---|
| `up` | 各入口存活（backend / storefront / Admin） | Uptime Kuma 外网拨测 |
| `http_5xx_rate` | 5xx 比例（5 分钟窗口） | 反向代理/应用日志统计 |
| `payment_webhook_failures` | 支付回调验签失败/处理失败次数 | 应用日志统计 |
| `whatsapp_webhook_failures` | WhatsApp 回调验签失败/处理失败 | 应用日志统计 |
| `whatsapp_webhook_latency_p95` | 回调处理 P95 | 应用日志 `latency_ms` |
| `outbox_backlog` | 待发送积压量、最老条目年龄 | 数据库查询 |
| `outbox_failed` | 失败待重试数量 | 数据库查询 |
| `reservation_expired_anomaly` | 预占过期异常（提前释放/未释放） | Worker 日志统计 |
| `disk_used_pct` | 磁盘使用率 | 主机采集（node_exporter 或脚本） |
| `cert_expiry_days` | 证书剩余天数 | Uptime Kuma 证书监控 |
| `backup_last_success_age_h` | 距上次成功备份小时数 | 备份任务打点 |
| `db_connections` | PG 连接数 | PG 统计 |
| `payment_amount_mismatch` | 回调金额/币种不一致告警 | 应用打点 |

## 3. 告警阈值（初始值，实测后调）

| 告警 | 阈值 | 级别 | 动作 |
|---|---|---|---|
| 入口不可用 | 连续 2 次拨测失败（1 分钟间隔） | P0 | 按 runbook 5.1 |
| 5xx 比例 | >5% 持续 5 分钟 | P0 | 查最近发布，考虑回滚 |
| 支付回调失败 | 5 分钟内 ≥3 次或成功率 <95% | P0 | runbook 5.2 |
| WhatsApp webhook 失败 | 5 分钟内 ≥3 次或成功率 <95% | P0 | runbook 5.3 |
| WhatsApp webhook P95 延迟 | >2s 持续 10 分钟 | P1 | 排查处理链路 |
| outbox 积压 | >100 条或最老 >10 分钟 | P1 | runbook 5.4 |
| 预占过期异常 | 5 分钟内 ≥5 次 | P1 | runbook 5.5 |
| 磁盘使用 | >80% | P1 | runbook 5.6 |
| 证书到期 | <14 天 | P1 | runbook 5.6 |
| 备份失败 | 任一失败或距上次成功 >26h | P0 | runbook 5.6 |
| DB 连接数 | >80% 上限 | P1 | 查连接泄漏 |
| 金额不一致 | 任一发生 | P0 | 立即人工核对，runbook 5.2 |

P0 = 立即处理并通知组长；P1 = 当日处理并记录。

## 4. 面板（MVP 最小集）

Uptime Kuma 一组状态页：

1. backend / storefront / Admin 存活
2. SSL 到期倒计时
3. 备份任务状态
4. 关键业务计数（支付回调成功/失败、WhatsApp 回调成功/失败、outbox 积压）——初期用脚本推送，Prometheus/Grafana 后置（ADR）。

## 5. 部署事件（部署监控的数据来源）

每次部署（staging / prod）由流水线发出结构化事件，字段：

```json
{
  "repo": "BiaogeAI002/whatsapp-mall",
  "environment": "staging|prod",
  "tag": "<commit-sha>",
  "previous_tag": "<上一版 tag>",
  "commit_range": "<from>..<to>",
  "prs": ["#12", "#13"],
  "status": "started|succeeded|failed|rolled_back",
  "snapshot_id": "<迁移前快照>",
  "timestamp": "<ISO8601>"
}
```

通道约定（design-backlog P0 #14）：

- 首选：GitHub Actions job 调 Orca CLI / Orca webhook automation，把事件发给部署监控。
- 前置条件待排查：runner 侧无 Orca CLI（GitHub 托管 runner 不预装且连不到本机 Orca）；需要 owner 完成 `gh auth login` 与 `orca auth login` 后，改用 Orca 的 GitHub 事件（`github.deploy_finished` / `github.workflow_finished`）唤醒部署监控。
- 兜底：事件写入发布记录（runbook 第 9 节）并发群，部署监控人工汇总。

部署监控的职责边界：只读汇总「本次部署包含哪些 PR、哪些失败」，不改代码、不改配置；处置决策归组长。

## 6. On-call（MVP）

- 值守人：部署监控（运维条目）+ 组长；MVP 无 7x24 轮班。
- 响应：P0 立即处理，P1 当日；无法处理时升级组长。
- 交接：每次值守结束在群里留一行状态（异常、未闭环项）。

## 7. 状态

本文件为草案：阈值、面板截图、采集脚本待环境建立后补；告警通道与部署事件通道待接。
