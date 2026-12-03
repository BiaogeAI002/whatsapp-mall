# 测试计划

> 状态：草案，未落地 · v0.7 · 2026-12-03
> 关联：[验收标准](acceptance.md)、[证据索引](evidence-index.md)、[工程契约](../engineering/contracts.md)、[CI/CD](../engineering/ci-cd.md)。

## 1. 目标与原则

测试要证明订单、库存、支付和消息链路在正常、重复、乱序和失败条件下仍可解释、可恢复且不重复产生业务副作用。

- PR CI 不访问真实 Meta WhatsApp、Stripe 生产环境或客户数据。
- 外部依赖通过同接口测试替身替代，不允许测试绕过业务入口直接修改数据库。
- 集成测试使用真实 PostgreSQL 16 和 Valkey 8，不使用 SQLite 或内存队列替代关键行为。
- 时间、随机数和外部 ID 可注入；禁止用真实 sleep 等待 30 分钟。
- 每个 AC 至少对应一个自动化证据或明确的人工验收项，统一登记在证据索引。

优先级：

- **P0（动工前）**：Fake Provider、契约 fixture、PostgreSQL/Valkey 集成测试骨架、AC→证据索引、首个业务 PR 的 CI 门禁。
- **P1（MVP 内）**：Playwright 关键结账冒烟、简中/RTL 页面检查、测试 WABA 与 Stripe test mode 夜间冒烟、故障注入和并发回归。
- **P2（二期）**：完整跨浏览器矩阵、两实例 silo 隔离、各市场真实支付/税费/地址/物流验收。

## 2. 测试层级

| 层级 | 目的 | 典型范围 | 运行位置 |
|---|---|---|---|
| 单元测试 | 快速验证纯业务规则与解析 | 签名、token、金额重算、状态映射、输入校验 | 每次 PR |
| 契约测试 | 防止 API 与外部事件格式漂移 | OpenAPI、事件 Schema、Meta/Stripe fixture | 每次 PR |
| 集成测试 | 验证模块协作与数据库不变量 | Medusa、PostgreSQL、Valkey、Inbox/Outbox、库存、支付、退款 | 每次 PR |
| E2E | 验证顾客和商户关键路径 | 结账页地址、配送、支付、错误态、简中与 RTL | 关键 PR、夜间或发版前 |
| 手工冒烟 | 验证真实外部系统表现 | 测试 WABA、真实客户端、Stripe test mode、承运商 | 夜间或发布前 |
| 人工验收 | 验证无法稳定自动化的业务与合规结果 | 模板审核、真机视觉、市场法规、COD 实收 | 发版或市场开通时 |

## 3. 测试替身

### 3.1 FakeWhatsAppProvider

与生产 `WhatsAppProvider` 实现同一接口，提供：

- 注入 text、interactive reply、order、status 和 malformed webhook；
- 使用测试 App Secret 生成合法 `X-Hub-Signature-256`；
- 捕获所有出站文本、交互消息和模板消息；
- 返回可控制的 message ID 和发送失败；
- 记录验证时的 `instance_id`、BSUID、接收人和模板版本。

### 3.2 FakePaymentProvider

与支付 Provider 接口一致，提供：

- 创建 PaymentIntent/Payment Session；
- 成功、失败、重复、迟到和顺序错乱回调；
- 金额、币种和订单不匹配事件；
- 全额/部分退款、退款重复与超额退款；
- 可查询的支付和退款状态；
- 固定的测试事件 ID 与签名。

### 3.3 时间与 ID

- 使用可注入时钟推进 5 分钟重复提交窗口、30 分钟结账/库存 TTL 和 COD 7 天关单。
- ID 生成器在测试中可预测，但生产实现不可依赖可预测性。
- 测试断言业务时间字段，而不是进程实际经过时间。

## 4. 集成环境

每次集成测试运行创建隔离数据库 schema 或独立数据库，启动：

- `postgres:16-alpine`；
- `valkey/valkey:8-alpine`；
- Medusa backend；
- FakeWhatsAppProvider；
- FakePaymentProvider；
- 需要 UI 验证时启动 checkout 应用。

测试结束后销毁数据库和缓存数据。不得在共享 staging 数据上执行破坏性退款、库存或迁移测试。

## 5. 必测行为

### 5.1 WhatsApp 与订单意图

- 合法签名接收，非法签名拒绝并记录安全日志。
- Meta 重试、批量 payload、重复 message ID 只产生一个 Inbox 记录和一个 order intent。
- 同一 conversation cart 5 分钟内重复提交返回同一结账链接；取消或过期后允许新建。
- 同实例下重复 BSUID、缺失手机号、不同实例相同 message ID 均不串单。
- 商品下架、改价、缺货、旧按钮和乱序交互返回可恢复错误。

### 5.2 库存

- 创建 Medusa Cart 时预占 30 分钟，时钟推进后 Worker 释放。
- 10 个并发请求抢 1 件库存，仅 1 个成功。
- 支付成功但预占已释放时，只能重新分配或自动取消并退款。
- 未发货、已发货、按商品、按金额和 COD 场景分别按 AC-REF-02 回补。

### 5.3 支付与退款

- 支付成功、失败、重复、迟到、取消后成功、已退款后成功均按明确规则处理。
- 金额、币种、实例或订单关联不一致时不得标记支付成功。
- 重复 Stripe event 不重复推进订单或退款。
- 超额退款、重复退款和并发退款只能有一个成功结果。
- COD 的订单状态与 `payment_status` 独立；签收、收款和 7 天关单分别验证。

### 5.4 消息与 Outbox

- Outbox 重试、租约过期重派、进程重启恢复和死信告警。
- 消息状态 `sent → delivered → read` 单调推进，`failed` 不被较早状态覆盖。
- 同一通知事件与接收人不会重复发送；失败可重试且可审计。
- 消息状态变化不驱动订单或支付状态。

### 5.5 E2E 与界面

- 购物车确认 → 地址 → 配送 → Stripe Payment Element → 结果页。
- 链接过期、价格改变、库存不足、支付失败和重复提交。
- 结账页按语言切换，关键 RTL 表单和布局正确。
- Admin 简中关键操作可用，Admin 入口处于反代认证之后。

## 6. AC 与测试层级

完整逐条证据在 [evidence-index.md](evidence-index.md) 登记。分组原则：

| AC 组 | 自动化主层 | 必需人工/沙箱证据 |
|---|---|---|
| AC-WA | 契约 + 集成 | 真实 WABA 中商品消息与按钮展示 |
| AC-ORD | 集成 + E2E | 真实发货通知模板 |
| AC-INV | 集成 + 并发 | 无 |
| AC-PAY | 契约 + 集成 + E2E | Stripe test mode 与支付异常 |
| AC-REF | 集成 + E2E | Stripe 测试退款、COD 线下退款记录 |
| AC-CUR | 单元 + E2E | 目标市场币种与 Stripe 支持性 |
| AC-ADDR | 集成 + E2E | 首批市场地址模板 |
| AC-TPL | 契约 + 集成 | Meta 逐语言模板审核和真机展示 |
| AC-MULTI | 集成 + 静态检查 | 两实例隔离环境（二期完整验收） |
| AC-SEC | 自动扫描 + 集成 + 人工 | 反代认证、恢复演练 |
| AC-QA | CI 本身 | 发布审批记录 |
| AC-I18N | E2E | 母语/视觉人工验收 |

测试 ID 建议使用 `UT-<AREA>-<NNN>`、`CT-<SOURCE>-<NNN>`、`IT-<AREA>-<NNN>`、`E2E-<AREA>-<NNN>`、`MAN-<AREA>-<NNN>`。

## 7. 测试证据

每个候选提交输出到：

```text
artifacts/verification/<sha>/
├─ manifest.json
├─ junit/
├─ coverage/
│  ├─ lcov.info
│  └─ summary.json
├─ openapi/
├─ playwright/
├─ logs/
└─ manual/
```

`manifest.json` 至少记录：

```json
{
  "commit_sha": "<40-char sha>",
  "environment": "ci",
  "started_at": "<ISO-8601>",
  "finished_at": "<ISO-8601>",
  "commands": [],
  "tool_versions": {},
  "result": "passed",
  "artifact_digests": {}
}
```

- JUnit/JSON 保存所有自动测试结果。
- lcov 与 summary 保存覆盖率及排除项。
- Playwright 失败时保存 trace，必要时保存截图；成功时不必上传视频。
- 日志必须脱敏手机号、地址、聊天正文、认证头和支付标识。
- 手工证据记录版本、环境、操作人、时间、市场、WABA/模板版本和截图。

证据可以保存在 CI artifact 或受控对象存储，但证据索引必须记录不可变链接或摘要；不能只写“本地通过”。

## 8. 外部环境与人工验收

- **PR**：只运行 FakeWhatsApp/FakePayment，不允许使用生产凭证。
- **夜间**：可运行 Docker 全链路、Stripe test mode；网络失败单独标记，不能掩盖断言失败。
- **staging**：使用独立 WABA、Stripe 测试密钥、独立数据库和域名。
- **生产发布前**：完成模板审核、真机展示、关键市场地址、退款和告警检查。
- **市场开通**：按市场记录税费、支付、隐私、语言和物流人工验收。

## 9. 覆盖率与失败策略

- 自研代码行覆盖率和分支覆盖率均 ≥80%。
- 支付、订单、库存、webhook 关键目录行/分支覆盖率均 ≥90%。
- Medusa 上游、生成代码、类型文件和迁移样板排除；排除列表由配置控制并在 PR 中可审查。
- 关键状态转换使用表驱动测试，覆盖率不能替代断言。
- 失败用例不得通过自动重试永久变绿；偶发失败必须记录 run、原因、负责人和修复期限。
- 新 flaky test 不得静默跳过；隔离必须绑定 issue/跟踪项和到期时间。

## 10. 待登记事项

- 待登记：测试证据保存期限和对象存储位置需要结合 PII 保留策略确定。
- 待登记：首批市场确定后，补充真实 WABA、Stripe 测试和地址模板的具体验收矩阵。
