# 消息模板清单（草案）

> 状态：草案，未落地 · v0.7 · 2026-12-03
> 范围：MVP 5 条交易类（utility）模板；营销模板与自动化放二期。
> 关联：[design-backlog.md](design-backlog.md) P0 #3、[dialogue-scripts.md](dialogue-scripts.md)、[open-questions.md](open-questions.md) #1/#3

## 0. 通用规则

- 全部为 utility 类；营销模板与交易模板分开管理（营销二期）。
- 24 小时会话窗口外主动通知必须用已审核模板；窗口内允许会话消息。
- 变量不得包含：完整地址、支付凭证、内部密钥、完整订单明细以外的敏感信息。
- 逐语言送审；每条模板维护「语言 → 审核状态」台账（未送审 / pending / approved / rejected）。
- 发送幂等键：`event_id + recipient`（recipient 为 BSUID）。
- 模板名与变量以 Meta 实际审核为准（T01 核实命名规则与变量上限）。

## 1. checkout_link_ready（结账链接）

- **触发**：order intent 创建 Medusa Cart 并生成结账链接后。
- **变量**：`customer_name?`、`checkout_link`、`expires_minutes`（默认 30）、`shop_name`。
- **示例（中文草案）**：`{shop_name}：您的订单已准备好，请在 {expires_minutes} 分钟内完成结账：{checkout_link}`
- **语言版本**：随首批市场确定（待定）。
- **审核状态**：未送审（TBD）。
- **备注**：窗口内也可用会话消息发送，省模板费（见 open-questions #7 成本模型）。

## 2. order_confirmation（订单确认）

- **触发**：订单支付成功（含 COD 下单成功）后。
- **变量**：`order_no`、`order_total`、`currency`、`payment_method`（online/COD）、`shop_name`。
- **示例（中文草案）**：`{shop_name}：订单 {order_no} 已确认，金额 {currency} {order_total}，支付方式：{payment_method}。`
- **语言版本**：待定。
- **审核状态**：未送审（TBD）。

## 3. order_shipped（已发货）

- **触发**：Admin 填写承运商 + 运单号并发货后。
- **变量**：`order_no`、`carrier`、`tracking_no`、`tracking_url?`、`shop_name`。
- **示例（中文草案）**：`{shop_name}：订单 {order_no} 已发货，承运商 {carrier}，运单号 {tracking_no}。`
- **语言版本**：待定。
- **审核状态**：未送审（TBD）。

## 4. refund_processed（退款完成）

- **触发**：全额/部分退款成功后。
- **变量**：`order_no`、`refund_amount`、`currency`、`refund_type`（full/partial）、`shop_name`。
- **示例（中文草案）**：`{shop_name}：订单 {order_no} 的退款 {currency} {refund_amount} 已处理（{refund_type}）。`
- **语言版本**：待定。
- **审核状态**：未送审（TBD）。
- **备注**：在线退款必发模板消息；COD 退款为线下记录，通知方式按实际流程（TBD）。

## 5. cod_payment_confirmed（COD 收款确认）

- **触发**：Admin 确认 COD 收款（或二期承运商回调）后。
- **变量**：`order_no`、`amount`、`currency`、`shop_name`。
- **示例（中文草案）**：`{shop_name}：订单 {order_no} 的货到付款 {currency} {amount} 已确认，感谢惠顾。`
- **语言版本**：待定。
- **审核状态**：未送审（TBD）。

## 6. 送审与运营

- 送审顺序：按首批市场的语言优先级逐条提交；每条模板每语言单独审核。
- 维护台账字段：模板名、语言、版本、变量、提交时间、状态、拒绝原因、重提次数。
- 模板变更需重新审核；线上只引用 approved 版本。
- WABA 质量评级与限额监控归入运营（P1）。

## 7. 待核实 / 待登记

- 首批市场与语言（待登记 open-questions #1）。
- Meta 模板命名/变量长度限制（T01 核实）。
- 结账链接窗口内普通消息策略的成本收益（关联 open-questions #7）。
