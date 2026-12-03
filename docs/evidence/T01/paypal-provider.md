# PayPal Provider 核实

> 核实日期：2026-12-03

## 结论

npm 未发现 Medusa v2 官方 PayPal payment provider。

当前主要社区候选：

| 项目 | 结果 |
|---|---|
| 包名 | `@alphabite/medusa-paypal` |
| 版本 | `0.2.6` |
| 许可证 | MIT |
| 最近发布 | 2026-04-17 |
| 仓库 | <https://github.com/alphabite-dev/medusa-paypal> |

## T01 决策

- 不接入 PayPal。
- 不把社区包视为官方兼容性保证。
- 进入 MVP 前单独验证：
  - 与 Medusa `2.23.0` 的 API/工作流兼容性
  - PaymentIntent/Order 状态映射
  - webhook 验签与幂等
  - 全额/部分退款
  - 维护活跃度和 issue 响应
