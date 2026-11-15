# A3 分组创建弹窗对齐

## 设计与范围

对应 D15、page-specifications.md 朋友圈分组及演示 /#/circle?tab=groups。管理者从分组列表创建命名分组，随后通过编辑维护成员。演示创建只收名称，本轮沿用该流程。

此前真实页面使用列表内常驻输入框，与演示弹窗入口不同。本轮恢复独立创建弹窗，复用 Modal、Input、Button、Label、useVersionedForm 和 useCircleCommand。groups.tsx 只组合列表和入口，group-creator.tsx 管理创建草稿与提交。使用既有 POST /groups 与共享契约，无新增接口或迁移。

## 业务与交互

- 创建提交统一校验，空白名称不能提交；字段错误关联输入。
- Escape、关闭、取消使用统一草稿保护，可继续编辑或放弃。
- 请求期间禁用输入和操作，失败保留草稿，成功关闭并刷新列表。
- 同内容失败重试沿用幂等键。浏览器模拟服务端成功后响应丢失，重试后只存在一个分组。
- 双语标题、辅助说明和操作使用 i18next；权限由现有管理者入口与服务端共同执行。

## 视觉检查

截图目录 /Users/revol/Documents/Codex/2026-10-29/wo。

- group-create-pair-{demo,live}-{desktop,mobile}.png 四张成对截图已逐张检查。桌面 1440×1000、手机 390×844，同为 owner 和相同分组名称/名单。
- group-create-zh-CN.png 与 group-create-retry-en.png 已检查，覆盖草稿及手机网络错误。
- 弹窗沿用统一宽度、Neutral 主题和圆角。真实页面采用统一右对齐页脚、分隔线与取消按钮，保留明确退出路径。名称上限沿用当前共享契约的80字符，演示原40字符，避免前端与正式API限制不一致。
- 侧栏 Logo 复用既有共享品牌组件。列表背景仍包含真实状态、名单摘要等差异，本轮不据弹窗验收关闭全页 D15。

## 验证

- pnpm check、pnpm build 通过；pnpm test 完整320项通过，0失败，日志 /tmp/palsproxy-group-create-test.log。
- group-create-browser.ts 通过中英文真实 Worker/浏览器流程，包含空值、草稿保护、丢响应同键重试、取消零写入。
- group-editor-browser.ts、group-roster-pairs-browser.ts 两项通过，回归组合编辑与归档名单，并采集演示/真实创建和编辑截图。
- 构建日志 /tmp/palsproxy-group-create-build.log；浏览器日志 /tmp/palsproxy-group-create-browser.log 与 /tmp/palsproxy-group-create-pairs.log。

D15 删除及完整管理复核仍开放，A3 与整体对齐计划继续执行。
