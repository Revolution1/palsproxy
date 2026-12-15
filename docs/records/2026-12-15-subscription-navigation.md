# 桌面订阅列表与子页面导航

使用本地 Chrome、真实 SPA、隔离 Worker 和 D1。四份合成订阅中有一份暂停。前后两次造数的时间、排序可能不同。没有访问生产环境。

## 同场景对照

| 场景 | 改前 | 改后 |
| --- | --- | --- |
| 订阅列表 | [两列卡片](assets/2026-12-15-subscription-navigation/before-subs.png) | [紧凑列表](assets/2026-12-15-subscription-navigation/desktop-subs.png) |
| 订阅详情 | [只到栏目](assets/2026-12-15-subscription-navigation/before-detail.png) | [显示订阅名称](assets/2026-12-15-subscription-navigation/desktop-detail.png) |

- 1440 × 1000 中文桌面下，首条记录从 467 px 的卡片变成 80 px 的列表行。四份订阅从首屏只能完整看到两份，变成四份都可见。[1280 × 800](assets/2026-12-15-subscription-navigation/desktop-subs-1280.png) 也可完整看到四份。
- 1024、1280、1440、1920 px 宽度下，中文和英文的输出格式、复制、详情及更多操作均在同一行，高度为 36 px，逐行对齐。空间较小时允许说明换行，见 [1024 px 英文](assets/2026-12-15-subscription-navigation/desktopEN-subs-1024.png)。[复制后的反馈](assets/2026-12-15-subscription-navigation/desktop-copied.png)用模拟剪贴板检查目标格式为 Surge，其余三份保持 Mihomo。实际链接未写入系统剪贴板或截图。
- 标题取自当前页面可见的资源信息。浏览器标签以当前资源开头，依次附上上级和站点名称。检查了新建、订阅详情、来源详情和编辑、内置方案、[代理入口](assets/2026-12-15-subscription-navigation/desktop-entry.png)、账户设置与后台审计。切换语言同步更新，重命名保存后标签和面包屑都显示新名称。[长名称](assets/2026-12-15-subscription-navigation/desktopLong-longDetail-1024.png)在正文中完整展示，顶部优先保留上级链接。附查 390 px 手机视口及 320 px 的订阅列表和长名称详情，没有整页横向溢出。未测试实体手机和 Safari。

## 验证

- 浏览器批次覆盖 5 个文件中的 7 个用例。首次重命名时发现延迟滚动，在页面绘制前聚焦并只滚动到可见位置后，创建编辑、列表与控件布局三项复测通过。保存后原链接不变，名称和状态筛选可通过详情面包屑返回，归档入口返回对应服务器。检查了 4 个桌面宽度下的控件位置和上级名称完整性。
- `pnpm check`、`pnpm build`、最后样式调整后的 `pnpm build:web` 和 `git diff --check` 通过。`pnpm test` 共 998 项，995 通过，0 失败。未指定专用 Playwright 模块及两个客户端程序，自动节点域名双语视口及官方 sing-box、Mihomo 配置校验共 3 项按条件跳过。
