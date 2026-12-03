# 设计补齐清单（design-backlog）

> 状态：讨论稿，未落地 · 版本 v0.5 · 2026-12-03
> 本文件汇总评审发现的未设计项。P0 = 动工前必须；P1 = MVP 内可补；P2 = 二期。
> v0.1 骨架：其余设计缺口待组长讨论汇总后并入。

## P0

- **客户身份模型**：BSUID（`from_user_id`）优先作为身份，手机号作联系方式兜底；共享手机号用 BSUID 区分；无手机号时用 BSUID；改名不适用。
  - 影响：conversation cart、订单归属、历史订单、opt-in 记录。
  - 关联：acceptance AC-WA-04/05、open-questions #10。

## P1

- **PII 保留期策略**：消息原文、手机号、地址的保留期；删除/导出流程（与 open-questions #10、security-baseline AC-SEC-07 联动）。

## P2

- （待补）
