# T01 证据索引

> 日期：2026-12-03
> 结论文档：[ADR-002](../../adr/ADR-002-t01-local-validation.md)

## 一键启动

```bash
./scripts/t01-up.sh
docker compose -f infra/compose.yml -f infra/compose.local.yml ps
```

The startup script injects the seed-created publishable API key into the
storefront container, so `/checkout` works without a manual database query or
container recreation.

服务入口：

- Medusa API：<http://localhost:9000>
- Medusa Admin：<http://localhost:9000/app>
- Checkout：<http://localhost:18000/checkout>

## 一键冒烟

```bash
./scripts/t01-smoke.sh
```

脚本验证：

1. 三个 HTTP 服务可访问。
2. 官方格式 WhatsApp order webhook 验签成功。
3. 重复 webhook 被 Inbox 去重。
4. order intent、Medusa Cart、库存预占和结账链接生成。
5. 结账 token 可换取 Cart，金额保持 Medusa 主单位（€60）。
6. 无 Stripe key 时 payment-session 返回明确 `503`。
7. 本地 system/manual provider fallback 由服务端完成 Cart，生成 Order。
8. `order.placed` 写回 `completed_order_id`，结账状态轮询可展示订单号。
9. `order.placed` 写入并派发订单确认 outbox。

## 质量命令

```bash
pnpm typecheck
pnpm lint
pnpm --filter @whatsapp-mall/backend test
DB_HOST=127.0.0.1 DB_PORT=55432 DB_USERNAME=medusa DB_PASSWORD=medusa_local_only pnpm --filter @whatsapp-mall/backend test:integration:modules
pnpm --filter @whatsapp-mall/backend build
pnpm --filter @whatsapp-mall/backend contracts:check
pnpm --filter @whatsapp-mall/backend contracts:types
pnpm --filter @whatsapp-mall/storefront build
```

## 证据文件

- `smoke.log`：Compose 健康检查、webhook、幂等、Cart、Stripe 阻塞和订单 fallback 输出
- `expiry.log`：注入业务时间后，过期报价被标记并释放库存
- `invalid-signature.log`：非法 Meta webhook 签名返回 401
- `t01-up.log`：一键启动、seed publishable key、注入 storefront 并构建
- `quality.log`：typecheck、lint、37 个单测、integration 命令 23 个结果（13 DB-backed + 9 domain unit + 1 Stripe precision）、build、contracts check
- `integration-modules.log`：claim owner、intent CAS、PI 映射、真实 claim payload、late_ok/late_refund/mismatch、Outbox dead letter
- `payment-scenarios.log`：真实 PG/Medusa service 返回形状下，late_ok、late_refund、mismatch、旧 PI 映射与过期状态场景逐项通过
- `migration-up-down-up.log`：WhatsApp migration `up → down → up`，并验证 PI 映射表 1 → 0 → 1
- `docker-build.log`：Node 22.22.0 镜像、后端与结账页生产构建结果
- `compose-ps.log`：四服务健康状态
- `compose-base-config.log`：生产基础 Compose 配置，无 `network_mode: host`
- `compose-config.log`：最终本地 Compose 合并配置，端口绑定和 local host-network override
- `production-guard.log`：生产 secret、默认 DB 密码、localhost origins、unsigned payload 断言
- `frontend-production-guard.log`：生产 storefront 拒绝 localhost backend URL
- `checkout-eur60.png`：已完成订单页显示 Order ID 与 `€60.00`
- `valkey.txt`：Valkey 版本和 AOF 状态
- `meta-policy.md`：Meta order webhook 与 Business App 政策核实记录
- `meta-order-webhook.txt` / `meta-catalog-overview.txt`：官方页面文本快照
- `paypal-provider.md`：PayPal provider 生态核实
- `paypal-npm.json`：npm 元数据原始查询结果
- `oas.txt`：OAS 版本、自定义 paths 和 SHA-256

## 明确未通过

- Stripe test PaymentIntent/Payment Element 的真实会话
- Stripe CLI test webhook 与 test refund
- `conversation_cart` 交互行为；当前仅有 schema/model，未宣称验证
- Meta 测试号真实发送
- 2026-11-15 Business App 订单工具下线的官方页面确认
- GitHub Actions 实际执行（账单/额度未解决；workflow 已就位，不等同于 CI 通过）

以上均未被冒烟脚本伪造为成功。
