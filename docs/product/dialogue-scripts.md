# WhatsApp 对话脚本（草案）

> 状态：草案 · v0.7 · 2026-12-03（未落地）
> 范围：MVP 购物对话状态机、菜单/关键词、分页、异常话术、超时策略；不含客服工作台（二期）。
> 关联：[design-backlog.md](design-backlog.md) P0 #2、[templates.md](templates.md)、[acceptance.md](acceptance.md) AC-WA 系列

## 1. 状态机

```mermaid
stateDiagram-v2
    state "IDLE 空闲" as IDLE
    state "浏览/搜索" as BROWSING
    state "商品详情" as DETAIL
    state "购物车" as CART
    state "订单确认" as ORDER_CONFIRM
    state "结账链接已发" as CHECKOUT_SENT
    state "已支付" as PAID
    state "COD 待收款" as COD_PENDING
    state "已过期" as EXPIRED
    state "等待人工" as WAITING_HUMAN

    [*] --> IDLE
    IDLE --> BROWSING: 浏览分类 / 关键词搜索
    BROWSING --> DETAIL: 点选商品
    DETAIL --> CART: 选规格/数量后加购
    CART --> BROWSING: 继续购物
    CART --> ORDER_CONFIRM: 提交订单意向
    ORDER_CONFIRM --> CHECKOUT_SENT: 生成结账链接
    CHECKOUT_SENT --> PAID: 支付成功
    CHECKOUT_SENT --> COD_PENDING: COD 下单
    CHECKOUT_SENT --> EXPIRED: 30 分钟未支付
    EXPIRED --> CHECKOUT_SENT: 重新发起（重读价格/库存）
    PAID --> [*]
    COD_PENDING --> [*]
    IDLE --> WAITING_HUMAN: 转人工
    BROWSING --> WAITING_HUMAN: 转人工
    CART --> WAITING_HUMAN: 转人工
    WAITING_HUMAN --> IDLE: 人工结束
```

- 一次会话只有一个活跃状态；乱序/重复事件按 message ID 去重后忽略或回退到当前状态。
- `waiting_human` 为 MVP 占位：只发固定话术并标记，人工处理在 Admin 侧完成（客服台二期）。

## 2. 入口菜单（固定）

1. 浏览分类
2. 关键词搜索
3. 查看购物车
4. 继续结账
5. 转人工

- 菜单文案随语言版本配置（首批语言待定，见 [open-questions.md](open-questions.md) #1）。
- 关键词至少覆盖：搜索/菜单/购物车/结账/退款/售后/人工（具体词表按语言补充，TBD）。

## 3. 商品列表与分页

- 交互列表最多 10 行/页；行标题 ≤24 字，描述 ≤72 字，按钮 ≤20 字。
- 分类最多两级；变体分步选择（商品 → 变体 → 数量）。
- 翻页按钮固定「下一页 / 上一页」；无结果给兜底话术并回到菜单。
- 图片必须是公网 HTTPS；售罄商品展示但不可加购。

## 4. 异常话术（预期行为）

| 场景 | 预期行为 |
|---|---|
| 点击旧按钮（消息过期） | 提示「该操作已过期」并重发当前有效菜单/列表 |
| 重复点击/重复消息 | 按 Meta message ID 去重，只处理一次；界面回同一结果 |
| 乱序事件 | 丢弃早于当前状态的事件或回退到当前状态，不重复建单 |
| 商品下架 | 提示不可购买，移出购物车（如已加购） |
| 商品改价 | 提示当前价，购物车按服务端重算价更新 |
| 缺货 | 提示缺货/部分缺货，阻止提交或调整数量 |
| 结账链接过期 | 提示过期，可重新生成（重读价格/库存，重新预占 30 分钟） |
| 重复支付 | PSP 幂等；若二次扣款自动退款（见 acceptance AC-PAY-05） |
| 订单已取消/已退款后支付成功 | 自动退款并告警 |
| 会话窗口外主动通知 | 只能发已审核模板（见 templates.md） |

## 5. 超时策略

- conversation_cart：保留 7 天；继续时重读价格/库存。
- 结账链接：30 分钟有效，与库存预占一致；过期可重发。
- 24 小时会话窗口：窗口内允许会话消息；窗口外主动通知必须用模板。
- 等待人工：MVP 只发固定话术并标记，SLA 待定（TBD）。

## 6. 话术示例（中文草案，供翻译）

- 欢迎：欢迎光临，请选择：浏览分类 / 关键词搜索 / 查看购物车 / 转人工。
- 搜索无结果：没有找到相关商品，换个关键词试试，或回复「菜单」返回。
- 已加购：已加入购物车，回复「购物车」查看，或继续选购。
- 结账链接：这是您的结账链接（30 分钟内有效）：{checkout_link}
- 链接过期：结账链接已过期，回复「继续结账」重新生成。

> 以上为草案；各语言正式文案随首批市场确定后送审，TBD。

## 7. 待核实 / 待登记

- 各语言关键词词表（待登记 open-questions #1）。
- 转人工的 SLA 与队列规则（待登记）。
- 商品消息交互组件的平台限制（列表行数/按钮数/字符数）以 Meta 官方文档为准（T01 核实）。
