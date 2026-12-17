# 模板库导入与版本升级验证

2026-12-16 · 本地 SPA、真实浏览器、隔离的 Worker 测试环境和合成数据。查看[设计决定](../decisions/0018-template-library.md)和[使用说明](../subscriptions.md#模板库)。本次没有部署、迁移数据库或向第三方发送配置。

## 核心流程

1. 从「模板库」导入含两个策略组的 Clash 文件。含 RULE-SET 时显示具体条目并禁止保存。换用支持的规则后，对照域名规则、最后的 MATCH、组名和待绑定项。浏览器请求检查没有发现测试用原始节点名称、服务器地址或密码。
2. 从「使用模板」进入已有订阅，选择合成节点并保存。导入第二版，验证订阅仍绑定 v1。新版同时改组成员和域名，当前订阅已对同一组指定节点。版本对照中须明确选择，取消后修订号不变。保留本地组并应用到草稿时也没有写订阅。保存后绑定 v2、保留原节点，规则随新版更新。
3. 对同一订阅调用 configuration-preview，检查 Mihomo 的 MATCH、Surge 的 FINAL 和 sing-box 的 route.final。三个结果都让新域名走 CN2，默认走 Default，旧域名已移除。此项只验证生成结果，没有启动三个原生客户端或进行公网连接。
4. 390 像素英文页面选择仅导入组，在指定默认出口前不能保存。另检查中英文目录、340 像素窄屏、固定版本、只读源码、局部复用、个人脚本与批量应用。6 个合成节点、2 个组、154 条规则的订阅编辑回归保持原模板绑定，增加来源后可单独调整组。
5. 键盘取消应用后再次确认的测试最初超时。确认按钮改用对话框的触发器，测试等待关闭动画结束并断言焦点回到按钮。修复后中英文确认、取消、参数变更、并发冲突及批量更新通过。

## 证据

- [导入与规则预览](2026-12-16-template-library/import.png) · [升级冲突](2026-12-16-template-library/upgrade.png) · [手机端仅导入策略组](2026-12-16-template-library/mobile.png)
- pnpm check 与 pnpm build 通过。pnpm test 共 1,035 项，1,032 通过、0 失败、3 跳过（自动节点域名浏览器、官方 sing-box 和 Mihomo 原生客户端检查）。完整回归期间的界面调整另以最终构建和针对性浏览器用例复核。
- Chrome 通过项目 Playwright fixture 运行 template-clash、recipe-builtins、recipe-library、subscription-layout、recipe-apply、subscription-local-routing 和 subscription-script-binding 浏览器用例。没有使用现有用户的浏览器资料。
- 解析在设备本地进行，文件上限 1 MiB，重建后的模板源码上限 64 KiB。复用原有 API、授权、版本与客户端生成器，没有增加后台抓取、定时任务或数据库。未测量生产 Supabase 或 Cloudflare Free 配额与 CPU，未做线上验收。
