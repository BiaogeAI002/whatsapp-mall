# Meta 政策与 order webhook 核实

> 核实日期：2026-12-03

## 官方 order webhook

官方页面：

- <https://developers.facebook.com/documentation/business-messaging/whatsapp/webhooks/reference/messages/order>

已确认 payload 包含：

- `catalog_id`
- `product_retailer_id`
- `quantity`
- `item_price`
- `currency`
- `text`

官方明确要求用 `user_id` / `from_user_id`（BSUID）识别用户；当用户使用用户名且手机号不可用时，`wa_id` / `from` 可能缺失。T01 已用 BSUID-only 单元测试覆盖该分支。

## WhatsApp catalog 与 cart

官方页面：

- <https://developers.facebook.com/docs/whatsapp/cloud-api/guides/sell-products-and-services>

已确认：

- Catalog 在 Meta Commerce Manager / Commerce API 中维护。
- 商品可通过 catalog、单品、多品和 carousel 消息分享。
- Cart 只属于某顾客与商家在特定设备上的聊天线程，不跨设备。
- 顾客发送 Cart 后，Meta 购物车被清空且不可编辑。
- Cloud API 目前不在聊天头部显示购物车图标。

因此本项目的持久 `conversation_cart` 与 Meta 临时 cart 必须分层。

## 2026-11-15 Business App 订单工具下线

在本次可访问的 Cloud API changelog 中没有找到该政策的独立官方公告；当前官方 changelog 可访问到 2026-05-12。

结论：

- order webhook 的当前存在和 payload 已核实。
- “2026-11-15 移除 Business App 订单页、状态跟踪、直接收款”仍需 Meta Business 后台或客户经理确认。
- 本项标记为外部政策待核实，不作为 T01 技术链路失败的替代理由。
