# 分流模板格式与只读代码

本地 Worker、隔离 D1 和 Chrome 使用合成来源。本地验收未改线上数据。

- [桌面 JSON 模板的 YAML 视图](assets/2026-12-14-template-format/template-yaml-zh-CN.png) 使用压成一行的 JSON，通过版本深链接打开，检查多行缩进、无水平溢出，键盘切回格式化 JSON。示例内容经 YAML 往返解析后与原 JSON 一致。
- [窄屏 YAML 原文与注释](assets/2026-12-14-template-format/template-comment-en.png) 通过 API 上传 YAML，检查注释可见，来源别名可识别，所选来源试运行只产生匹配节点，未保存订阅。
- 浏览器入口为 recipe-library-browser.ts 与 recipe-source-alias-browser.ts，两者均覆盖中英文。使用本机 Chrome 和构建产物。模板正文随不可变版本保存。客户端分发仍按订阅目标生成，不复制源码注释。
- 本地 template:check 读取带注释的 template.yaml 和 context.json 成功。重复键、多文档、别名、未知标签和非映射根被拒绝。
- 保存回读测试逐字核对含注释的 YAML。下载包中的 YAML 示例通过本地订阅创建和脱敏配置预览，确认局域网直连规则。pnpm check、pnpm build、pnpm test 均通过。

## 生产部署

2026-12-14 以 25d1b7b 加工作区模板与 SGP 改动构建，Wrangler 4.161.0 使用项目专用配置和 --keep-vars。版本 1b56be6d-a467-45b8-a85d-564e22972977 接管 100%，前版 b136bb89-a42b-4a0e-833e-f9d653e405c1。D1 无待执行迁移，变量、绑定、四项 Cron 核对一致，未更换密钥或套餐。

- Worker 入口和 WASM 与 dry-run 逐字节相同。源码映射路径前缀、文件元数据和空内容表示有差异，995 条路径尾部、非空源码与映射一致。首页多出 Cloudflare Insights 脚本，入口、模板选择器、高亮 JS、skill 和双架构 Agent 下载文件与构建产物相同。
- OpenAPI 的创建模板格式含 yaml 和 json，脚本 SDK 1 保持开启。匿名订阅详情返回 401。授权回读已有 JSON 版本与 154 条规则，脱敏预览保留公司出口、CN 直连和默认出口，智能分流预览 SG 组两项。未在生产创建测试资产、下载用户配置或变更订阅。带注释 YAML 的上传回读和浏览器验证见本地记录。

## 我的方案与发布复核

首次发布后，20:30 的 ced37936 重新发布了心跳修复，线上入口变为 index-qtnAV5KN.js，创建方案的 OpenAPI 缺少 yaml。以 53cabea 为基线恢复模板和地区识别，b5e02d09 在 100% 流量上运行；首页、分流页面和下载包核对一致，既有 JSON 模板可读。后续主分支需同时包含这两批变更，避免发布相互覆盖。

[个人列表](assets/2026-12-14-template-format/asset-deletion-list-zh-CN.png) 和方案说明页均可发起删除，复用原来的版本、分享和订阅占用检查。[窄屏占用提示](assets/2026-12-14-template-format/asset-deletion-blocked-en.png) 提供对应订阅入口。删除整个方案需确认名称和全部版本范围，删除单个版本仍在修订详情。

本地隔离实例使用 Chrome 验证中英文的模板和脚本删除、取消、绑定阻止、冲突重查、丢失响应重试、保留脚本筛选，以及版本删除后在“版本与源码”中跨过已删版本。生产仅检查删除影响，没有删除真实方案。
