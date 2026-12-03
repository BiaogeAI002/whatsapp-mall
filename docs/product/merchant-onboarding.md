# 商户开通（Merchant Onboarding）

> 状态：草案，未落地 · 版本 v0.7 · 2026-12-03
> 关联：[scope.md](scope.md)、[acceptance.md](acceptance.md)、[go-live-checklist.md](../operations/go-live-checklist.md)、[runbook.md](../operations/runbook.md)、[ADR-001-stack.md](../adr/ADR-001-stack.md) 第 3 节（infra/provision）
> 范围：单租户。一个商户 = 一个实例（env `INSTANCE_ID`），对应一套 Medusa + 独立库。二期 silo 多租户时本流程参数化后由控制面执行。

## 1. 开通流程总览

```text
1. 部署实例（Compose + 域名 + SSL）
2. 配置 Region / 币种 / 税 / 运费
3. 配置销售渠道 / 库存位置
4. 开通支付（Stripe / COD）
5. 绑定 WhatsApp（WABA / 号码 / 模板）
6. 商户 Admin 账号与认证
7. 商品导入 / 上架
8. 冒烟验收（go-live-checklist 子集）
9. 交付商户使用
```

一期由部署监控/组长手工按脚本执行；**脚本必须幂等、参数化**（tenant 参数 = 实例标识），二期控制面直接复用同一套脚本。

## 2. 脚本说明（`infra/provision/`，待实现）

| 脚本 | 作用 | 幂等要求 |
|---|---|---|
| `provision-instance.sh` | 创建实例目录/env/Compose 项目，生成 `INSTANCE_ID`，初始化库 | 已存在则跳过并校验 |
| `provision-region.sh` | 创建 Region（国家/币种/税率/支付 provider/配送选项） | 按 code 查重 |
| `provision-tax.sh` | 配置含税价 + 单税率/Region | 覆盖式幂等 |
| `provision-shipping.sh` | 配置配送选项/运费/包邮门槛 | 按名称查重 |
| `provision-channels.sh` | 销售渠道 + 库存位置 | 按名称查重 |
| `provision-payment.sh` | Stripe provider 配置 + COD manual provider 开关 | 按 provider ID 校验 |
| `provision-whatsapp.sh` | WABA / phone number ID 映射、模板登记表初始化 | 按 WABA+号码 查重 |
| `provision-admin.sh` | 商户 Admin 用户、强口令策略、反代认证 | 按邮箱查重 |
| `import-products.ts` | 商品/变体/图片导入（CSV/JSON） | 按 SKU 查重，支持 dry-run |

约束：

- 脚本只调 Medusa Admin API / 官方 CLI，不直接写业务表。
- 所有脚本先 `--dry-run` 输出变更计划，确认后再执行。
- 执行记录写入实例目录的 `provision.log`（不含密钥）。

## 3. Region / 币种 / 税 / 运费 checklist

| # | 项目 | 说明 |
|---|---|---|
| 3.1 | Region 国家与币种 | 每个目标市场一个 Region；货币为 Region 结算币种 |
| 3.2 | 商品多币种价格 | 每个 Region 下商品价格齐备（AC-CUR-01） |
| 3.3 | 税率 | MVP 含税价 + 单税率/Region；多税率二期（AC-ADDR-04） |
| 3.4 | 货币舍入 | 按币种最小单位舍入（design-backlog P0 #12） |
| 3.5 | 配送选项 | 每 Region 的配送方式与费率；不支持配送的国家明确阻止（AC-ADDR-02/03） |
| 3.6 | 包邮门槛 | 如启用，按 Region 配置 |
| 3.7 | 地址字段模板 | 按市场配置必填字段（open-questions #9，依赖首批市场） |

## 4. 销售渠道 / 库存位置 checklist

| # | 项目 | 说明 |
|---|---|---|
| 4.1 | 默认销售渠道 | 结账页与 Admin 使用同一渠道，避免商品「看不见」 |
| 4.2 | 库存位置 | 默认仓；商品变体挂到默认位置 |
| 4.3 | 库存预占 | 确认走 Medusa 原生库存；预占 30 分钟由结账链接有效期对齐（AC-INV-01） |

## 5. 支付开通 checklist

| # | 项目 | 说明 |
|---|---|---|
| 5.1 | Stripe 账户 | 商户自己的 Stripe 账户（单租户）；restricted key 最小权限 |
| 5.2 | Webhook 端点 | 指向本实例域名；secret 写入本实例 env |
| 5.3 | Payment Element | 域名注册（如适用）；卡数据只在 Stripe iframe（AC-SEC-02） |
| 5.4 | COD 开关 | 按市场启用；manual payment provider；收款状态字段启用（AC-PAY-06） |
| 5.5 | 退款权限 | Admin 操作员具备退款权限；动作写审计（design-backlog P0 #6） |
| 5.6 | 对账 | 每日/每周按 runbook 第 8 节对账 COD；在线支付按 Stripe 流水核对 |

## 6. WhatsApp 开通 checklist

| # | 项目 | 说明 |
|---|---|---|
| 6.1 | WABA 与号码 | 商户自己的 WABA 或本实例专用号码；phone number ID 写入实例配置 |
| 6.2 | 服务端映射 | `WABA/phone ID → INSTANCE_ID` 映射（AC-SEC-08），未映射拒绝 |
| 6.3 | 模板 | 5 条 utility 模板逐语言送审（go-live-checklist 第 2 节） |
| 6.4 | Webhook | 回调指向本实例；验签 secret 独立配置 |
| 6.5 | opt-in / STOP | 商户收集方式与退订处理上线（design-backlog P0 #5） |

## 7. Admin 账号与交付

| # | 项目 | 说明 |
|---|---|---|
| 7.1 | 商户账号 | 强口令；反代认证（Cloudflare Access 或等价）（AC-SEC-05） |
| 7.2 | 语言 | Admin 简体中文（Profile 切换）；商品内容按商户语言 |
| 7.3 | 培训交付 | 商品上架、订单、发货、退款、COD 收款操作说明（一页操作卡） |
| 7.4 | 支持入口 | 故障/售后联系渠道与值班安排告知商户 |

## 8. 开通验收（交付前必过）

1. 商品上架 → 结账页可见（含币种/税/运费正确）。
2. WhatsApp 发关键词 → 商品列表 → 加购 → 结账链接 → 支付/COD → 订单可见。
3. 发货模板、退款模板真实收到。
4. Admin 操作审计可见。
5. 备份与监控已覆盖本实例（多租户时按实例核对）。
6. 交付记录归档（配置清单 + 截图 + 验收人）。

## 9. 状态

草案：脚本未实现；checklist 随首批市场（open-questions #1）与地址模板（#9）确定后细化；二期由控制面调用同一套脚本。
