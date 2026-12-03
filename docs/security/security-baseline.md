# 安全基线（AC-SEC 展开）

> 状态：讨论稿，未落地 · 版本 v0.6 · 2026-12-03
> 对应：[acceptance.md](../product/acceptance.md) AC-SEC-01 ~ 10；复核：安全检查。

## AC-SEC-01 全站 HTTPS + HSTS

- **要求**：所有对外入口（结账页、Admin、API、webhook）仅 HTTPS；HTTP 永久重定向；下发 HSTS。
- **实现建议**：Caddy 自动 HTTPS；HSTS `max-age` ≥ 6 个月；内部服务间也尽量 TLS 或走私有网络。
- **验收方式**：外部扫描/curl 验证 80→443 跳转、HSTS 头存在、无明文 HTTP 接口。

## AC-SEC-02 Payment Element，无卡数据

- **要求**：卡号、CVV 等支付凭证不进入本系统任何组件、日志、数据库；卡数据只在 Stripe iframe 内。
- **实现建议**：MVP 用 Medusa 官方 Stripe provider（PaymentIntent + Payment Element）；PCI 等级按 Stripe 问卷确认（不直接宣称 SAQ A）；若必须整页 Checkout Session，需自定义 provider 与回调适配（单独工作量，不进 MVP）；PayPal 待 T01 核实后加入。
- **验收方式**：代码与网络抓包核查无卡字段；确认卡数据只在 Stripe iframe。

## AC-SEC-03 Webhook 验签 + 幂等 + 异步处理

- **要求**：WhatsApp webhook 校验 `X-Hub-Signature-256`；原始事件先落 Inbox 再快速 200；支付回调同样验签并去重。
- **实现建议**：Inbox 唯一键 = Meta message ID；支付事件唯一键 = Stripe event ID；处理异步化，避免超时重投。
- **验收方式**：伪造签名被拒；重复投递不重复建单/改状态；超时场景有重试且不重复。

## AC-SEC-04 金额服务端重算并与 PSP 核对

- **要求**：商品价格、运费、税费一律服务端重算；支付回调校验金额、币种、实例、订单关联。
- **实现建议**：不信任客户端与 Meta 订单消息中的价格；order intent 记录原始价与重算价差异。
- **验收方式**：篡改客户端金额无法影响订单；回调金额不一致时拒绝并告警。

## AC-SEC-05 Admin 访问：反代认证 + 强口令 + 限流 + 审计

- **要求**：MVP 中 Admin 走 HTTPS，前置反代认证（Cloudflare Access 或等价，邮箱 OTP/MFA）+ 强口令 + 登录限流/锁定 + 审计日志；不引入企业版 RBAC/OIDC。
- **实现建议**：Cloudflare Access（或等价反代认证）放在 Admin 前；没有 Access 时用强口令 + 登录限流/锁定 + 操作员 IP 白名单；改价、退款、发货等动作记审计日志。
- **验收方式**：未认证不可达 Admin；暴力尝试触发限流/锁定；审计日志可查。

## AC-SEC-06 密钥不入库 + CI secret scan

- **要求**：API key、支付密钥、WhatsApp token 不入库、不进仓库、不进镜像。
- **实现建议**：env / secret manager 注入；CI 集成 secret scan（如 gitleaks）；密钥轮换预案。
- **验收方式**：仓库与镜像扫描无密钥；泄露检测门禁生效。

## AC-SEC-07 PII 日志脱敏 + 保留期

- **要求**：手机号、地址、聊天记录最小化采集；日志脱敏；保留期可配置；支持删除/导出。
- **实现建议**：日志字段掩码（手机号中间位、地址摘要）；保留期策略；删除/导出接口或流程。
- **验收方式**：抽查日志无明文 PII；保留期与删除流程可演示。

## AC-SEC-08 实例级配置只由服务端解析

- **要求**：实例（tenant）由服务端通过 WABA / phone number ID 映射到 instance（env `INSTANCE_ID`）解析；前端不传 `tenant_id`；跨实例访问必须 403/404。
- **实现建议**：服务端中间件解析实例；共享缓存/队列 key 预留实例前缀；所有查询带实例作用域。
- **验收方式**：跨实例访问测试返回 403/404；伪造实例参数无效。

## AC-SEC-09 依赖 / 容器扫描进门禁

- **要求**：依赖漏洞与容器镜像扫描纳入 CI 门禁。
- **实现建议**：依赖扫描 + 镜像扫描（如 Trivy）；高危阻断合并；Renovate 每周提 PR。
- **验收方式**：CI 对高危漏洞拦截；修复记录可查。

## AC-SEC-10 备份加密 + 至少一次恢复演练

- **要求**：备份加密存储；至少完成一次恢复演练。
- **实现建议**：每日 `pg_dump` + 媒体备份，异地保存；演练记录归档。
- **验收方式**：备份文件加密可验证；恢复演练记录（RPO 24h / RTO 4h）。

## 附：WhatsApp 合规要点

- 主动通知必须使用已审核模板；24 小时会话窗口外仅能发模板。
- 营销类模板需顾客 opt-in。
- 模板逐语言送审；语言与顾客语言匹配。
- 聊天记录与手机号按 PII 规则最小化存储与保留。

## 状态

本文件为讨论稿：安全措施随实现落地；验收证据在对应 PR 与测试中提供。
