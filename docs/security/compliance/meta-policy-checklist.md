# Meta / WhatsApp 政策合规清单（草案）

> 状态：草案，需法务/owner 审核 · v0.7 · 2026-12-03
> 说明：按 Meta 官方文档整理的运营前检查清单；政策会变化，执行前以 Meta 官方最新文档为准。
> 相关：[隐私政策](privacy-policy.md)、[禁止商品清单](prohibited-goods.md)、[安全基线](../security-baseline.md)、[acceptance.md](../../product/acceptance.md) AC-TPL 系列。

## 1. 账号与资质

- [ ] Meta Business 账号完成**商务验证（Business Verification）**
- [ ] WhatsApp Business Account（WABA）创建，绑定生产号码（非虚拟号/可接收验证）
- [ ] 显示名称（Display Name）提交审核并符合命名规范
- [ ] 开启**两步验证（Two-step verification）**
- [ ] Cloud API 应用创建，权限（如 `whatsapp_business_messaging`、`whatsapp_business_management`）通过 App Review
- [ ] System User 与长期 Token 创建，按最小权限绑定具体 WABA

## 2. 消息政策（Messaging Policy）

- [ ] **opt-in**：营销类消息发送前取得用户明确同意，留存证据（时间、来源、文案版本）
- [ ] **opt-out**：支持 STOP 等退订关键词，立即生效并记录
- [ ] **24 小时会话窗口**：窗口内可自由文本；窗口外仅能发送已审核模板
- [ ] **模板分类**：营销（marketing）/ 交易（utility）/ 验证（authentication）分类正确
- [ ] **模板审核**：逐语言提交审核，变量与内容符合政策；被拒模板有修改重提流程
- [ ] **质量评级（Quality Rating）**：监控号码质量，低质量时降级发送
- [ ] **消息限额（Messaging Limits）**：按账号层级控制日发送量，避免超限
- [ ] 禁止发送垃圾消息、未经同意的营销、误导性内容

## 3. 商业与目录政策（Commerce Policy）

- [ ] 销售商品不在 [Meta Commerce Policy 禁止清单](prohibited-goods.md)内
- [ ] 若启用 Catalog：商品数据合规、retailer_id 与 SKU 映射（见架构文档）
- [ ] 商品与价格信息真实准确

## 4. 数据使用限制

- [ ] 不在 Meta 平台获取的数据用于广告投放或转售
- [ ] 聊天记录与手机号按 [数据保留策略](../data-retention.md) 最小化存储
- [ ] 遵守 Meta 平台条款与开发者政策

## 5. 计费与预算

- [ ] 了解模板/对话计费模型与免费额度
- [ ] 配置支付方式与预算告警

## 6. 二期多租户注意

- [ ] 每租户独立 WABA/商品目录（Meta 规定一个 account hierarchy 只绑定一个目录）
- [ ] Tech Provider / Embedded Signup 流程与审核周期提前排期

## 7. 运营前最终检查

- [ ] 隐私政策链接挂到 WhatsApp Business 资料与结账页
- [ ] 客服入口与退订指引在会话中可达
- [ ] 模板清单（product/templates.md）逐条送审通过
