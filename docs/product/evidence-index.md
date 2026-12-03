# 验收证据索引

> 状态：草案，未落地 · v0.7 · 2026-12-03
> 关联：[验收标准](acceptance.md)、[测试计划](test-plan.md)、[工程契约](../engineering/contracts.md)。

## 1. 使用方式

每个验收项必须有证据，不允许用一句“已验证”代替。候选提交使用统一目录：

```text
artifacts/verification/<sha>/
```

至少包含：

```text
manifest.json
junit/
coverage/lcov.info
coverage/summary.json
openapi/
playwright/
logs/
manual/
```

若证据在 CI artifact 或受控对象存储中，本索引填写不可变链接和摘要；禁止只写本地路径。

状态枚举：

- `未开始`：尚无测试或人工项；
- `进行中`：已实现但证据不完整；
- `通过`：自动测试通过且证据可追溯；
- `人工通过`：按人工检查清单完成并留证；
- `失败`：当前候选不满足 AC；
- `豁免`：有负责人、理由和到期时间的书面豁免。

## 2. 自动证据登记模板

| 字段 | 内容 |
|---|---|
| Commitment | `<完整 commit SHA>` |
| Test ID | `<UT/CT/IT/E2E-ID>` |
| 执行命令 | `<command>` |
| 环境 | `<local/ci/staging>` |
| 结果文件 | `artifacts/verification/<sha>/junit/<file>` |
| 日志 | `artifacts/verification/<sha>/logs/<file>` |
| 失败 trace | `artifacts/verification/<sha>/playwright/<file>` |
| 结论 | `<通过/失败/豁免>` |

## 3. A. WhatsApp 入口与商品呈现

覆盖 [acceptance.md](acceptance.md) 的 AC-WA-01 至 AC-WA-07。

| AC | 自动化/人工 | 计划 Test ID | 证据路径 | 状态 |
|---|---|---|---|---|
| AC-WA-01 | 契约 + 集成 + 真实 WABA 人工 | `CT-META-*`、`IT-WA-*`、`MAN-WA-001` | `artifacts/verification/<sha>/{junit,manual}/` | 未开始 |
| AC-WA-02 | 集成 | `IT-WA-SEARCH-001` | `artifacts/verification/<sha>/junit/` | 未开始 |
| AC-WA-03 | 单元 + 集成 | `UT-WA-PRICING-*`、`IT-WA-PRODUCT-*` | `artifacts/verification/<sha>/junit/` | 未开始 |
| AC-WA-04 | 集成 | `IT-WA-CART-*` | `artifacts/verification/<sha>/junit/` | 未开始 |
| AC-WA-05 | 集成 + 并发 | `IT-WA-INTENT-*` | `artifacts/verification/<sha>/junit/` | 未开始 |
| AC-WA-06 | 集成 | `IT-WA-CHECKOUT-LINK-*` | `artifacts/verification/<sha>/junit/` | 未开始 |
| AC-WA-07 | 集成 + 并发 | `IT-WA-IDEMPOTENCY-*` | `artifacts/verification/<sha>/junit/` | 未开始 |

## 4. B. 订单与状态

覆盖 AC-ORD-01 至 AC-ORD-05。

| AC | 自动化/人工 | 计划 Test ID | 证据路径 | 状态 |
|---|---|---|---|---|
| AC-ORD-01 | 集成 + E2E | `IT-ORD-COMPLETE-*`、`E2E-CHECKOUT-*` | `artifacts/verification/<sha>/{junit,playwright}/` | 未开始 |
| AC-ORD-02 | 单元 + 集成 | `UT-ORD-MAPPING-*`、`IT-ORD-STATE-*` | `artifacts/verification/<sha>/junit/` | 未开始 |
| AC-ORD-03 | 集成 + 时钟 | `IT-ORD-TIMEOUT-*` | `artifacts/verification/<sha>/junit/` | 未开始 |
| AC-ORD-04 | 集成 + 真实模板人工 | `IT-ORD-SHIPPED-*`、`MAN-TPL-SHIPPED-*` | `artifacts/verification/<sha>/{junit,manual}/` | 未开始 |
| AC-ORD-05 | 集成 | `IT-ORD-MESSAGE-STATUS-*` | `artifacts/verification/<sha>/junit/` | 未开始 |

## 5. C. 库存

覆盖 AC-INV-01 至 AC-INV-05。

| AC | 自动化/人工 | 计划 Test ID | 证据路径 | 状态 |
|---|---|---|---|---|
| AC-INV-01 | 集成 + 时钟 | `IT-INV-RESERVE-*` | `artifacts/verification/<sha>/junit/` | 未开始 |
| AC-INV-02 | 集成 + 时钟 | `IT-INV-EXPIRE-*` | `artifacts/verification/<sha>/junit/` | 未开始 |
| AC-INV-03 | 集成 + 并发 | `IT-INV-CONCURRENCY-*` | `artifacts/verification/<sha>/junit/` | 未开始 |
| AC-INV-04 | 集成 | `IT-INV-REALLOCATE-*` | `artifacts/verification/<sha>/junit/` | 未开始 |
| AC-INV-05 | 集成 | `IT-REF-RESTOCK-*` | `artifacts/verification/<sha>/junit/` | 未开始 |

## 6. D. 支付

覆盖 AC-PAY-01 至 AC-PAY-07。

| AC | 自动化/人工 | 计划 Test ID | 证据路径 | 状态 |
|---|---|---|---|---|
| AC-PAY-01 | 契约 + E2E + Stripe 沙箱 | `CT-PAY-*`、`E2E-PAY-*`、`MAN-PAY-STRIPE-*` | `artifacts/verification/<sha>/{junit,playwright,manual}/` | 未开始 |
| AC-PAY-02 | 集成 | `IT-PAY-VALIDATE-*` | `artifacts/verification/<sha>/junit/` | 未开始 |
| AC-PAY-03 | 契约 + 集成 | `CT-STRIPE-*`、`IT-PAY-IDEMPOTENCY-*` | `artifacts/verification/<sha>/junit/` | 未开始 |
| AC-PAY-04 | 单元 + 集成 | `UT-CHECKOUT-TOKEN-*`、`IT-CHECKOUT-LINK-*` | `artifacts/verification/<sha>/junit/` | 未开始 |
| AC-PAY-05 | 集成 | `IT-PAY-EXCEPTION-*` | `artifacts/verification/<sha>/junit/` | 未开始 |
| AC-PAY-06 | 集成 + 时钟 | `IT-COD-*` | `artifacts/verification/<sha>/junit/` | 未开始 |
| AC-PAY-07 | 集成 + E2E | `IT-PAY-RETRY-*`、`E2E-PAY-FAILURE-*` | `artifacts/verification/<sha>/{junit,playwright}/` | 未开始 |

## 7. E. 退款

覆盖 AC-REF-01 至 AC-REF-04。

| AC | 自动化/人工 | 计划 Test ID | 证据路径 | 状态 |
|---|---|---|---|---|
| AC-REF-01 | 集成 + Stripe 沙箱 | `IT-REF-FULL-*`、`MAN-REF-STRIPE-*` | `artifacts/verification/<sha>/{junit,manual}/` | 未开始 |
| AC-REF-02 | 集成 + 并发 | `IT-REF-PARTIAL-*` | `artifacts/verification/<sha>/junit/` | 未开始 |
| AC-REF-03 | 集成 | `IT-REF-COD-*` | `artifacts/verification/<sha>/junit/` | 未开始 |
| AC-REF-04 | 集成 | `IT-REF-IDEMPOTENCY-*` | `artifacts/verification/<sha>/junit/` | 未开始 |

## 8. F. 多币种

覆盖 AC-CUR-01 至 AC-CUR-04。

| AC | 自动化/人工 | 计划 Test ID | 证据路径 | 状态 |
|---|---|---|---|---|
| AC-CUR-01 | 集成 | `IT-CUR-PRICE-*` | `artifacts/verification/<sha>/junit/` | 未开始 |
| AC-CUR-02 | 集成 + E2E | `IT-CUR-ORDER-*`、`E2E-CUR-*` | `artifacts/verification/<sha>/{junit,playwright}/` | 未开始 |
| AC-CUR-03 | 契约 + 集成 | `CT-PAY-CURRENCY-*`、`IT-CUR-PSP-*` | `artifacts/verification/<sha>/junit/` | 未开始 |
| AC-CUR-04 | 单元 + E2E | `UT-CUR-FORMAT-*`、`E2E-CUR-FORMAT-*` | `artifacts/verification/<sha>/{junit,playwright}/` | 未开始 |

## 9. G. 地址与配送

覆盖 AC-ADDR-01 至 AC-ADDR-05。

| AC | 自动化/人工 | 计划 Test ID | 证据路径 | 状态 |
|---|---|---|---|---|
| AC-ADDR-01 | 集成 + E2E | `IT-ADDR-*`、`E2E-ADDR-*` | `artifacts/verification/<sha>/{junit,playwright}/` | 未开始 |
| AC-ADDR-02 | 集成 + E2E | `IT-ADDR-COUNTRY-*`、`E2E-ADDR-COUNTRY-*` | `artifacts/verification/<sha>/{junit,playwright}/` | 未开始 |
| AC-ADDR-03 | 集成 + E2E | `IT-SHIPPING-*`、`E2E-SHIPPING-*` | `artifacts/verification/<sha>/{junit,playwright}/` | 未开始 |
| AC-ADDR-04 | 集成 | `IT-TAX-*` | `artifacts/verification/<sha>/junit/` | 未开始 |
| AC-ADDR-05 | 市场人工 | `MAN-ADDR-<market>` | `artifacts/verification/<sha>/manual/` | 未开始 |

## 10. H. 模板消息与合规

覆盖 AC-TPL-01 至 AC-TPL-04。

| AC | 自动化/人工 | 计划 Test ID | 证据路径 | 状态 |
|---|---|---|---|---|
| AC-TPL-01 | 单元 + 集成 | `UT-TPL-WINDOW-*`、`IT-TPL-*` | `artifacts/verification/<sha>/junit/` | 未开始 |
| AC-TPL-02 | 单元 + 集成 | `UT-TPL-*`、`IT-TPL-*` | `artifacts/verification/<sha>/junit/` | 未开始 |
| AC-TPL-03 | 契约 + Meta 人工 | `CT-META-TPL-*`、`MAN-TPL-<locale>` | `artifacts/verification/<sha>/{junit,manual}/` | 未开始 |
| AC-TPL-04 | 集成 + 人工 | `IT-OPT-IN-*`、`MAN-PRIVACY-*` | `artifacts/verification/<sha>/{junit,manual}/` | 未开始 |

## 11. I. 多租户预留

覆盖 AC-MULTI-01 至 AC-MULTI-03。

| AC | 自动化/人工 | 计划 Test ID | 证据路径 | 状态 |
|---|---|---|---|---|
| AC-MULTI-01 | 静态检查 + 集成 | `IT-CONFIG-*` | `artifacts/verification/<sha>/junit/` | 未开始 |
| AC-MULTI-02 | 集成 | `IT-INSTANCE-ISOLATION-*` | `artifacts/verification/<sha>/junit/` | 未开始 |
| AC-MULTI-03 | 集成 + 运维 | `IT-PROVISION-*`、`MAN-PROVISION-*` | `artifacts/verification/<sha>/{junit,manual}/` | 未开始 |

一期只有一个真实实例时，AC-MULTI-02 可通过两套实例映射和隔离测试证明机制，但不能据此宣称完整 silo 升级和运维已验收。

## 12. J. 安全

覆盖 AC-SEC-01 至 AC-SEC-10。

| AC | 自动化/人工 | 计划 Test ID | 证据路径 | 状态 |
|---|---|---|---|---|
| AC-SEC-01 | 部署检查 | `SEC-TLS-*` | `artifacts/verification/<sha>/logs/` | 未开始 |
| AC-SEC-02 | 代码 + 网络人工 | `SEC-PAYMENT-DATA-*` | `artifacts/verification/<sha>/manual/` | 未开始 |
| AC-SEC-03 | 契约 + 集成 | `CT-WEBHOOK-*`、`IT-WEBHOOK-*` | `artifacts/verification/<sha>/junit/` | 未开始 |
| AC-SEC-04 | 单元 + 集成 | `UT-AMOUNT-*`、`IT-PAY-VALIDATE-*` | `artifacts/verification/<sha>/junit/` | 未开始 |
| AC-SEC-05 | 集成 + 人工 | `SEC-ADMIN-*` | `artifacts/verification/<sha>/{junit,manual}/` | 未开始 |
| AC-SEC-06 | CI 扫描 | `SEC-SECRET-SCAN` | `artifacts/verification/<sha>/logs/` | 未开始 |
| AC-SEC-07 | 代码 + 日志抽查 | `SEC-PII-*` | `artifacts/verification/<sha>/logs/` | 未开始 |
| AC-SEC-08 | 集成 | `IT-INSTANCE-ISOLATION-*` | `artifacts/verification/<sha>/junit/` | 未开始 |
| AC-SEC-09 | CI 扫描 | `SEC-DEPENDENCY-SCAN`、`SEC-IMAGE-SCAN` | `artifacts/verification/<sha>/logs/` | 未开始 |
| AC-SEC-10 | 运维演练 | `MAN-BACKUP-RESTORE-*` | `artifacts/verification/<sha>/manual/` | 未开始 |

## 13. K. 质量与交付门禁

覆盖 AC-QA-01 至 AC-QA-05。

| AC | 自动化/人工 | 计划 Test ID | 证据路径 | 状态 |
|---|---|---|---|---|
| AC-QA-01 | CI | `CI-FAST-*`、`CI-SECURITY-*` | `artifacts/verification/<sha>/logs/` | 未开始 |
| AC-QA-02 | CI 集成 | `CI-MIGRATION-*` | `artifacts/verification/<sha>/logs/` | 未开始 |
| AC-QA-03 | CI 覆盖率 | `CI-COVERAGE-*` | `artifacts/verification/<sha>/coverage/` | 未开始 |
| AC-QA-04 | CI 契约 | `CT-OAS-*` | `artifacts/verification/<sha>/openapi/` | 未开始 |
| AC-QA-05 | 契约检查 | `CT-ERROR-*`、`CT-IDEMPOTENCY-*` | `artifacts/verification/<sha>/{junit,openapi}/` | 未开始 |

## 14. L. 多语言与 RTL

覆盖 AC-I18N-01 至 AC-I18N-03。

| AC | 自动化/人工 | 计划 Test ID | 证据路径 | 状态 |
|---|---|---|---|---|
| AC-I18N-01 | E2E + 人工 | `E2E-I18N-*`、`MAN-I18N-*` | `artifacts/verification/<sha>/{playwright,manual}/` | 未开始 |
| AC-I18N-02 | E2E + 人工 | `E2E-RTL-*`、`MAN-RTL-*` | `artifacts/verification/<sha>/{playwright,manual}/` | 未开始 |
| AC-I18N-03 | E2E + 人工 | `E2E-ADMIN-ZH-*`、`MAN-ADMIN-ZH-*` | `artifacts/verification/<sha>/{playwright,manual}/` | 未开始 |

## 15. 候选版本签收

| 字段 | 内容 |
|---|---|
| Commit SHA | `<sha>` |
| 镜像 digest | `<backend/storefront digests>` |
| 自动证据 manifest | `artifacts/verification/<sha>/manifest.json` |
| 未通过 AC | `<列表或“无”>` |
| 豁免项 | `<AC、负责人、理由、到期>` |
| QA 结论 | `<通过/不通过>` |
| 人工验收负责人 | `<姓名/角色>` |

只有所有自动门禁通过、必须的人工项完成、豁免均已批准时，QA 才能签收候选版本。
