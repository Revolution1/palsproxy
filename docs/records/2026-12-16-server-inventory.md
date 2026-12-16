# 服务器列表与跨页状态提示

2026-12-16，本地 Chrome、实际 SPA 构建、隔离 Worker 与 D1 测试账号。密度对照使用相同的五行合成数据，改后追加一行控制已连接但内核运行失败的例子。通过 main 的 Workers Builds 发布，无后端、协议或迁移改动。

## 服务器列表

[改前 1280](assets/2026-12-16-server-inventory/before-zh-CN-1280.png) · [改后 1280](assets/2026-12-16-server-inventory/final-zh-CN-1280.png) · [改后 1440](assets/2026-12-16-server-inventory/final-zh-CN-1440.png)

按表格容器的 scrollWidth 与 clientWidth 之差计算横向溢出。以下宽度与行高均为 CSS 像素，长名称与多项告警允许换行。

| 视口 | 改前行高 | 改后行高 | 表格溢出改前 → 改后 |
| --- | --- | --- | --- |
| 中文 1440 | 104 | 59–73 | 0 → 0 |
| 中文 1280 | 104 | 59–73 | 144 → 0 |
| [中文 1024](assets/2026-12-16-server-inventory/final-zh-CN-1024.png) | 104 | 59–74 | 344 → 0 |
| [英文 1024](assets/2026-12-16-server-inventory/final-en-1024.png) | 104 | 71–89 | 660 → 0 |
| [中文 390](assets/2026-12-16-server-inventory/final-zh-CN-390.png) | 395–459 | 326–376 | 0 → 0 |

- [入口计数](assets/2026-12-16-server-inventory/final-zh-CN-tip.png)按当前、暂停、归档排列。暂停包含在当前内，未知数量不补零。数字可跳转到入口列表。
- [配置上报](assets/2026-12-16-server-inventory/final-zh-CN-report.png)保留简短状态，提示显示完整说明、期望版本和已应用版本。控制连接与心跳同列，跨年显示年份。
- [需要关注](assets/2026-12-16-server-inventory/final-zh-CN-attention.png)显示控制问题和证书提醒数，已过期、尚未生效、内核失败等用红色。悬停、键盘聚焦或点按可读具体原因。箭头直达处理页，打开检查面板才请求入口与证书详情。
- [刷新失败](assets/2026-12-16-server-inventory/machine-cached-zh-CN.png)提示上次成功获取时间。状态未确认时不沿用绿色。拒绝访问时隐藏既有数据。

## 其他页面

| 场景 | 扫读和操作 |
| --- | --- |
| [来源库](assets/2026-12-16-server-inventory/source-list-1280.png) | 同步失败且无节点标红，仍可用旧快照时用橙色，重试用蓝色。 |
| [订阅检查](assets/2026-12-16-server-inventory/subscription-generation-failed-zh-CN.png) | 区分进行中、通过和失败。失败原因与结果同色。订阅默认链接标明已启用、已暂停或已撤销。 |
| [我的活动](assets/2026-12-16-server-inventory/activity-after-1440.png)和[操作审计](assets/2026-12-16-server-inventory/activity-owner-1440.png) | 普通记录保持中性，区分已排队、成功和失败。失败行的详情入口同步强调。 |
| [API 密钥](assets/2026-12-16-server-inventory/keys-zh-CN.png) | 有效、过期、已撤销分开显示，撤销和删除用红字与图标。 |
| [证书](assets/2026-12-16-server-inventory/certificate-renewal-zh-CN.png) | 分开展示申请、续期、部署、观察与日期有效性。观测过期时不以绿色确认当前证书有效。 |

## 验收范围

服务器列表与按需检查、来源列表、订阅列表与默认链接、生成检查、活动与审计、自动化密钥、证书部署与续期均在本地浏览器复核。订阅默认链接测试等待版本刷新后再次取链接，验证暂停、恢复、重置、失败重试和旧版本禁止展示新链接。额外运行的 subscription-links-browser.ts 因查找多链接管理按钮超时，该入口按[产品规则 M02](../product-rules.md)后置，未启用或修改多链接功能。

本批 `pnpm check`、`pnpm build` 和 `git diff --check` 通过。`pnpm test` 共 1025 项，1022 通过、3 跳过、0 失败。浏览器流程单独执行，未计入上述数字。
