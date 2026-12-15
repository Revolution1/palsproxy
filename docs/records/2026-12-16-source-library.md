# 来源库与加入订阅 · 桌面复核

2026 年 12 月 15 日至 16 日，在本机 Chrome 中使用当前 SPA、隔离 Worker 和 D1 验证。使用合成账号、节点与上游响应。不同轮次的列表顺序和时间有变化。未操作生产数据。

## 同场景对照

| 场景 | 改前 | 改后 |
| --- | --- | --- |
| 六条来源 | [两列卡片](assets/2026-12-16-source-library/before-desktop.png) | [桌面列表](assets/2026-12-16-source-library/desktop.png) |
| 上游概览 | [维护操作分散](assets/2026-12-16-source-library/before-overview.png) | [刷新计划与订阅关联](assets/2026-12-16-source-library/overview.png) |
| 仅更改分享范围 | [保存前看不到名单](assets/2026-12-16-source-library/before-circle.png) | [新增成员与排除规则](assets/2026-12-16-source-library/circle.png) |
| 绑定后尚未下载 | [多组指标](assets/2026-12-16-source-library/before-usage-self.png) | [摘要与成员记录](assets/2026-12-16-source-library/usage-self.png) |

- 1512 × 860 桌面首屏从完整显示两个来源提升到六个。最终一轮行高 62–67 px，第六行底部在第 716 px。[1280 × 768](assets/2026-12-16-source-library/narrow.png) 第六行在第 707 px 结束。超长名称、多个用途或额外警告会增加行高。
- [批选 15 条列表中的来源](assets/2026-12-16-source-library/sticky.png)，滚至底部时加入按钮距视口顶部约 84 px。切换归属、搜索、清空筛选后保留选择，已暂停的选中项可移除。
- [混合加入](assets/2026-12-16-source-library/mixed.png) 时，选三项，其中一项已存在。[进入草稿](assets/2026-12-16-source-library/draft.png) 后从接口读取，订阅仍只有原来一项。保存后包含三个不同来源，原链接保持不变。再次只选已有来源时检查按钮禁用。
- [添加来源](assets/2026-12-16-source-library/add-dialog.png) 展示三种方式，默认每六小时刷新。无节点时根据同步结果显示重试或等待。朋友的[只读概览](assets/2026-12-16-source-library/friend.png) 可查看节点和订阅关联。12 个上游节点只有一种协议，[筛选 JP](assets/2026-12-16-source-library/region.png) 后剩两个。先保存地区和标签再保存禁用目标，读取结果确认三项均保留。
- 分享范围变化只读预览，未保存时没有写入。验证了修改账户限制时的显式确认和版本冲突、排除成员后旧链接失效、暂停与恢复、删除前的影响确认。更新记录按日期分组，接口没有提供跨事件操作 ID，同秒事件保持独立。
- 英文窄屏的统计按钮改为可换行。[390 px 使用情况](assets/2026-12-16-source-library/en-usage.png)、来源列表、概览、节点和分享页面均未出现文档级横向溢出。

## 验证与范围

- pnpm check、pnpm build、调整后的 pnpm build:web 和 git diff --check 通过。pnpm test 共 1005 项，1002 项通过，0 项失败。未指定专用浏览器模块与客户端程序，默认跳过自动节点域名渲染、官方 sing-box 和 Mihomo 校验三项。
- 定向浏览器批次 17 项中首次通过 14 项。更新折叠的导入设置、请求头默认值以及朋友圈内嵌成员明细的测试路径，修正英文窄屏换行后，三项复测通过。另通过节点标注和禁用目标的双语浏览器用例。真实客户端未在本轮启动。
- 订阅列表复用已读取的个人配置，响应增加 source_ids，未增加数据库列或迁移。来源类型、归属和搜索走服务端。可用、需要处理、分发已暂停在每页活动来源内判断，存在多页时显示范围提示。个人订阅每页 50 份，可继续加载关联，未加载完时不判定为从未使用。
