# 从来源页扩到全站的桌面复审

2026-11-27，在本地构建的 PalsProxy 上进行。以下画面使用隔离的测试成员、来源、服务器和临时数据库。上一批来源导入与立即刷新有独立的[业务验收和截图](2026-11-27-source-refresh.md)。

## 哪些问题来自共享层

| 实测问题 | 用户现在看到的变化 | 修改位置 |
| --- | --- | --- |
| 我的订阅、资源治理和服务器列表里，同一排搜索框高 44px，选择器高 36px。站点设置的单行字段也用了两种尺寸。朋友圈专门给选择器加了 44px 强制高度。 | 常规输入框、选择器和操作按钮采用同一个尺寸，桌面 36px，390px 宽的页面为 44px。多行输入框按内容显示。 | 原生控件旧样式限定到未使用 shadcn 的元素；Input、SelectTrigger 和 Button 从共享变量取值。删掉来源表单和朋友圈筛选对默认高度的局部覆盖。 |
| 控件高度统一后，服务器列表的状态选择器仍比搜索框高出 7px。表单中的 Radix Select 会附带一个隐藏的原生 select，原先按子元素顺序设置的外边距落在了可见按钮下面。 | 搜索、状态和「筛选」的上沿与下沿对齐，字段标签也对齐。 | 两个字段组使用同样的 grid 和 gap，按可见布局排版。 |
| 订阅、模板详情的页签到面板原来相隔 27px。页签列表的外边距、Tabs 自带的 gap 会叠加，相同规则还会影响监控里的内层页签。 | 详情的一层页签到内容为 14px，切换后只有当前面板参与布局。返回按钮、资源标题和下方操作也使用共同间距。 | ResourcePage 负责相邻区块的距离，TabsContent 遵循隐藏属性。段落和表格的旧外边距让位给卡片使用的 gap、space-y 和普通文档流。 |
| 多个页面的高频入口全是文字，圈内公告和邀请共用同一个信封。部分独立页面复用了子视图标题，打开后缺少一级标题。 | 编辑、创建、复制、二维码、查看资料、监控等保留文字并配 Lucide 图标。公告使用扩音器、邀请使用信封。当前导航和页签用蓝色图标，后台有待办时数量用琥珀色。API 与自动化、邀请记录和后台分组在独立页面有一级标题。 | 基础页签与工作区导航处理当前项；业务组件决定操作图标、实际状态和标题层级。 |

## 三轮覆盖

1. **按真实路由查共用实现。** 从首次设置、登录、受邀加入追到工作区，核对订阅、来源、朋友圈、通知与邀请、活动、模板与脚本、服务器与节点、API 与自动化、账户、后台首页和十个管理入口，也核对旧链接和未匹配路由。只在演示代码中存在的页面没有计入。
2. **用两种角色实际走。** 成员在 17 个桌面场景中查看列表、创建和详情、成员/分组/分享、公告、邀请、模板、密钥、账户、个人活动和模板套用。管理员及服务器所有者在 17 个场景检查后台、成员详情弹层、服务器列表、服务器和节点详情。另检查访客登录与首次设置。桌面视口为 1440 × 1000。
3. **同数据复走并测量。** 在页面读取真实控件边界、页签间距、隐藏面板和文档宽度。用键盘和窄屏英文复查图标、换行、焦点与返回，并通过真实页面操作验证下面的流程。

## 桌面对照

| 页面与观察点 | 改前 | 改后 |
| --- | --- | --- |
| 我的订阅 · 搜索与状态齐边 | [原图](assets/2026-11-27-cross-page-ui/member-before-subscriptions.png) | [原图](assets/2026-11-27-cross-page-ui/member-after-subscriptions.png) |
| 订阅详情 · 编辑入口、页签与复制区 | [原图](assets/2026-11-27-cross-page-ui/member-before-subscription-detail.png) | [原图](assets/2026-11-27-cross-page-ui/member-after-subscription-detail.png) |
| 朋友圈 · 成员、分组、分享与个人资料 | [原图](assets/2026-11-27-cross-page-ui/member-before-circle.png) | [原图](assets/2026-11-27-cross-page-ui/member-after-circle.png) |
| 模板详情 · 应用与修订操作的层级 | [原图](assets/2026-11-27-cross-page-ui/member-before-recipe-detail.png) | [原图](assets/2026-11-27-cross-page-ui/member-after-recipe-detail.png) |
| API 与自动化 · 创建密钥与接入说明 | [原图](assets/2026-11-27-cross-page-ui/member-before-automation.png) | [原图](assets/2026-11-27-cross-page-ui/member-after-automation.png) |
| 后台概览 · 关注对象和待办数量 | [原图](assets/2026-11-27-cross-page-ui/admin-before-overview.png) | [原图](assets/2026-11-27-cross-page-ui/admin-after-overview.png) |
| 站点设置 · 单行字段和说明 | [原图](assets/2026-11-27-cross-page-ui/admin-before-site.png) | [原图](assets/2026-11-27-cross-page-ui/admin-after-site.png) |
| 自建服务器 · 筛选、监控与刷新范围 | [原图](assets/2026-11-27-cross-page-ui/admin-before-fleet.png) | [原图](assets/2026-11-27-cross-page-ui/admin-after-fleet.png) |
| 节点详情 · 状态、页签与连接设置 | [原图](assets/2026-11-27-cross-page-ui/admin-before-node-connection.png) | [原图](assets/2026-11-27-cross-page-ui/admin-after-node-connection.png) |

公共入口另有[登录改前](assets/2026-11-27-cross-page-ui/public-before-login.png)、[改后](assets/2026-11-27-cross-page-ui/public-after-login.png)、[首次设置改前](assets/2026-11-27-cross-page-ui/public-before-setup.png)、[改后](assets/2026-11-27-cross-page-ui/public-after-setup.png)。这两组图的基线已使用共享控件尺寸，比较的是最后一轮操作图标与字段说明分组。首次设置提交按钮从 y=710 上移到 y=632，邮箱和部署密钥的说明紧贴对应字段。

## 按用户任务复核

- 成员从来源创建订阅、切换到 Surge 并打开二维码。搜索成员后在原列表打开资料。创建 API Key、查看一次性交付并回到列表。接入说明跟随当前权限规则，密钥继承用户的全部业务权限。
- 管理员打开成员详情，按 Esc 回到发起操作的行。「刷新列表」更新当前筛选的服务器，「刷新概览」更新全局摘要，对应请求分别返回 200。节点详情支持鼠标和键盘切换到连接设置、事件。
- 以前从列表行点「运行监控」，URL 已经选中服务器，但键盘焦点仍在行按钮，监控曲线在 1000px 视口下方。现在点击或用回车可定位到所选服务器监控标题，按浏览器后退回到该行，带定位片段的直达链接也可打开同一处。[定位后的桌面实图](assets/2026-11-27-cross-page-ui/admin-after-fleet-monitor.png)
- 成员可筛选个人活动后清除筛选，复制他人分享的模板得到自己的私有副本。从套用页选择已有订阅后，试运行成功、明确确认，再用 API 读回真实的模板绑定。1440 × 640 下另查二维码弹窗，二维码和关闭按钮同时可见，点击关闭和 Esc 都可返回。[活动](assets/2026-11-27-cross-page-ui/member-inspected-activity.png) · [分享的模板](assets/2026-11-27-cross-page-ui/member-inspected-recipe-shared.png) · [套用到订阅](assets/2026-11-27-cross-page-ui/member-inspected-recipe-apply.png)
- 模板的删除操作随低频维护项放在现有「修订详情」。中英文浏览器验证了删除前检查、订阅正在引用时阻止删除、最后一份修订的指引、取消及冲突后恢复。
- 英文朋友圈的页签一度在 390px 视口撑到 439px，现已能换行。同批 5 个英文成员入口在 390px 和 1440px 均无页面横向溢出。390px 下服务器和节点详情的页签也可完整切换。
- 管理员后台使用真实查询结果决定待办强调色。数量为零使用中性色，服务器待处理显示实际状态。成员账户与邀请页按测试身份的权限显示对应入口。
- 长内容、服务端授权和外部登录各有独立验收范围。本轮的访客画面覆盖本地登录入口和首次设置表单，设置页面使用未初始化的状态响应；第三方 OAuth 回跳、真实首次初始化写入、外部客户端运行和所有错误分支不在本次视觉复验范围内。

## 防止复发

跨页面浏览器断言已并入项目现有的 `test:browser`。它在订阅和服务器列表同时测量搜索、下拉和操作控件，覆盖桌面顶边/高度与窄屏触控高度，并在服务器详情测量页签间距与隐藏面板。该检查识别出了服务器状态选择器残留的 7px 偏移。[测试入口](../../apps/worker/test/integration/source-subscription-desktop-browser.ts)

服务器列表的既有浏览器用例也加入了监控标题获焦且位于视口的断言。[列表与监控](../../apps/worker/test/integration/machine-inventory-browser.ts)

本批集中项目回归 970 项全部通过。最后一轮调整后另行核对类型、生产模式构建、33 项前端测试，以及涉及的跨页布局、服务器列表与详情、模板删除浏览器用例。来源创建弹窗原有的中英文控件尺寸、退出保护和保存位置检查也已通过。
