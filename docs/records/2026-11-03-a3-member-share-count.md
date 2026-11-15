# A3 成员可见分享统计

## 用户任务与业务语义

对应 D14。成员目录卡片和资料抽屉显示对当前身份可见的分享总数，用户可打开资料查看来源，再进入来源详情或创建订阅。统计跨全部来源分页，查看本人资料也排除私有来源。有效非私有来源仍须通过所有者状态、分组授权、排除名单和当前 Key 来源范围校验。归档和删除来源排除，暂停分发仍可发现，数量不代表可以下载或在线。

缺少 sources:read 的 Key 返回 null，表示无法读取统计；有 scope 但明确来源范围内无分享时返回 0。公开成员响应与后台成员响应分离，后台不增加此字段。成员列表和来源列表在各自请求的数据快照上使用同一规则，两次请求之间的权限或资源变化可能造成数量变化。

## 模块和接口

repositories/source-access.ts 提取已有来源读取授权谓词及有效分享过滤，CircleRepository 聚合统计与 SourceRepository 查询复用，避免独立维护两份授权。成员当前页在单条 SQL 内返回统计，没有逐成员请求。listSources 增加 visible_shared 视图，可结合 owner_id 查询资料中的分享，原 shared 仍保持本人分享的语义。

MemberShareCount 复用双语文案，卡片和抽屉保持相同口径。卡片以底部分隔线组织数量与操作，内容长短不影响同排操作对齐；短资料保持紧凑。抽屉将数量置于分享标题下。截图发现英文单节点显示 1 nodes，已补节点数量的单复数词条并增加浏览器断言。Logo、Neutral token 与现有 Avatar、Badge、Button、Sheet 共用。

## 验证范围

member-share-count.test 覆盖普通成员、本人、owner、私有来源、排除名单、批准分组及移出、暂停分发、归档、删除、Key scope 和来源范围。52 个来源场景确认统计覆盖 50+2 两页。成员公开字段契约测试同步更新。

member-details-browser 覆盖中英文卡片与抽屉数量、分享读取失败重试、私人来源隔离、节点数量单复数、长分组、关闭焦点与来源/订阅入口。member-details-pairs-browser 和 member-directory-pairs-browser 生成演示/真实的桌面与手机对照。

## 截图检查

截图保存于 /Users/revol/Documents/Codex/2026-10-29/wo。

- directory-pair-{demo,live}-{desktop,mobile}.png 共四张，核对 Logo、三列/单列卡片、筛选区及底部数量和按钮。真实隔离数据为四人且部分资料为空，演示为三人且资料完整，卡片高度差异按内容保留。
- member-details-pair-{demo,live}-{desktop,mobile}.png 共四张，核对资料、分组、分享数量、来源卡片和操作间距。按页面规格保持右侧 Drawer 和手机全宽；演示仍为居中弹层。测试来源名及节点数与演示不同。
- member-drawer-{zh-CN,en}.png 共两张，核对长分组完整换行、普通成员可见范围和英文手机布局。

十张布局截图已逐张检查。英文单复数修正后的手机截图已复查，显示 1 node。最终检查、构建、311 项完整回归和三项浏览器测试通过。日志位于 /tmp/palsproxy-share-count-check-final.log、/tmp/palsproxy-share-count-build-final.log、/tmp/palsproxy-share-count-tests-final.log 和 /tmp/palsproxy-share-count-browser-verified.log。临时演示服务已关闭。

## 剩余范围

D14 仍有头像和整体目录收口，A3 还包含分组名单/分享影响、我的分享汇总、会话和活动等任务。本轮没有新数据库迁移，人工预览仍需此前 0046 简介迁移；当前截图与流程验证使用隔离数据库。
