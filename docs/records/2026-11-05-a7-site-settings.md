# A7 站点设置实施与验证

原计划 /admin/site：名称、介绍、帮助、默认语言/时区、预览和取消。

## 实现

0088 为 instance_state 添加四项偏好，旧数据默认空介绍/帮助、zh-CN、Asia/Shanghai。更新仍使用原角色授权、If-Match 和审计事务；省略新增字段保留原值，兼容仅改名称的旧 API。帮助链接仅允许 HTTPS 或空值，时区通过 Intl 校验。

SiteEditor 复用 useVersionedForm、共享契约与现成控件，支持预览、字段错误、草稿保留、冲突重载和放弃确认。system/status 返回公开站点偏好；用户主动选择的语言优先，站点默认值不写为个人偏好。共享 formatDate 使用站点时区，页脚显示介绍和帮助链接。

## 证据与限制

- 类型检查、构建通过。
- /tmp/palsproxy-a7-site.log：站点保存、旧调用保留、非法链接/时区、普通成员/受限 Key/版本冲突测试通过。
- /tmp/palsproxy-a7-settings-batch.log：circle 测试通过；setup 原夹具只加载0001，扩展加载0088后 /tmp/palsproxy-a7-setup.log 5/5 通过，保留未迁移数据库诊断。
- /tmp/palsproxy-a7-site-browser.log：中文桌面/英文手机2/2通过，15357 ms；覆盖真实保存、页脚更新、刷新、取消确认零写入、保留个人语言和无偏好默认语言。
- 已查看 /Users/revol/Documents/Codex/2026-10-29/wo/admin-site-en.png；修正截图前焦点和滚动状态后页面正常。
- 未迁移或部署现有环境；尚需演示成对截图、全站时区格式覆盖复核、真实旧实例升级及统一回归。不能因此关闭A7或整体计划。

## 2026-11-06 管理设置批次

- 旧实例升级专项使用已有站点、会话和 Key 的数据库，回退到0088前的字段结构再应用真实迁移；保留原名称、版本及凭证，旧版仅更新名称请求保留新增偏好。不是生产迁移演练。
- 管理设置读取和提交均在最终数据库操作复核当前 Key scope，拒绝认证后已撤权的旧 Principal。专项2/2，日志 `/tmp/palsproxy-a7-site-upgrade.log`。
- 发现原共享 formatDate 已支持站点时区，但27个功能模块直接构造 Intl formatter，导致模板、订阅历史和监控等显示仍依赖浏览器时区。统一使用 siteDateTimeFormat，保留各处精度、UTC存储及请求时间边界。跨日期单元1/1，浏览器验证上海切换洛杉矶后模板/用户日期从11月6日变成11月5日，刷新保留且不覆盖个人语言。日志 `/tmp/palsproxy-a7-timezone-unit.log`、`/tmp/palsproxy-a7-timezone-browser.log`。
- 初次浏览器夹具误修改不可变版本记录被数据库拒绝；已改为仅设置可变资源的显示时间，不削弱生产约束。
- 演示对照发现真实站点页错误地将预览堆在长表单底部；改回桌面左右分栏、手机纵向排列、独立保存区及确认过的双P品牌图标。保留现有草稿、取消、冲突和真实保存行为，不复制演示中的字母占位标。
- 已查看演示 `admin-site-demo.png` 与修改前真实中英文截图，最终修改的集中浏览器及截图验收见下续记。本项不代替A8全站验收。

最终集中检查/构建通过（`/tmp/palsproxy-a7-settings-final-{check,build}.log`）；中文桌面、英文手机保存取消及跨日期时区浏览器3/3通过（16314ms，`/tmp/palsproxy-a7-settings-final-browser.log`）。已查看最终 `admin-site-zh-CN.png` / `admin-site-en.png`：桌面分栏、手机顺序阅读、双P标志及独立操作区正常。累计管理批次全量已启动，`/tmp/palsproxy-a7-management-batch-full.log`，尚未得到终态。
