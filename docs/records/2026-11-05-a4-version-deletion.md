# A4 单版本删除、连续上传与空缺导航

## 用户任务和边界

D17/D18 规定删除被依赖版本前先解除依赖，不静默升级。本次版本列表加入逐版本“删除版本 N”：确认显示该版本的订阅/共享阻断，暂停订阅也阻断。其他版本仍被使用或共享时允许删除无依赖版本。最后一个版本引导到说明页的“删除整个资产”，不留下没有版本管理入口的空资产。

复用整个资产删除的 ConfirmAction、依赖列表、同键请求与未知结果核对；依赖查询按 version 过滤。明确使用“当前版本未绑定/未共享”的文案，避免把其他版本正在使用的资产说成整体闲置。取消、删除和版本浏览均不修改订阅绑定。

## 工程与数据

0059 新增 last_version 并从升级前 revision 回填。资产 revision 用于并发控制，上传和单版本删除增长；last_version 只在上传时增长；latest_version 是当前存在的最高版本。新增 previous_version/next_version 表达相邻存在的版本。私有读取/列表/上传响应返回 revision；共享目录仍不暴露作者私有最新状态。

上传现在检查资产头部的 revision，按 last_version+1 分配版本，不能因最新版本已删除而无法继续上传，也不能复用被删除编号。version 查询和目录使用实际存留版本。资产详情和订阅高级设置使用相邻元数据，取代 version±1。

GET /recipes/{id}/versions/{version}/deletion 和 DELETE 同路径（不含 /deletion）分别检查和执行。DELETE 的 If-Match 是资产 revision，要求 Idempotency-Key。事务在删除前重新检查当前身份、Key、所有者、修订、剩余版本和目标依赖，使用 0058 显式 guard 移除目标版本。只返回 ok 和 remaining_version，不删除其他版本或隐式改变分享。原有整个资产删除仍独立成立。

删除回执在原资产存在时检查当前 Key ID 授权，撤权不能读取回执；整资产不存在后的无秘密回执按已记录的原凭据和当前写 scope 核对。OpenAPI、skill、引擎文档和模块图同步区分 revision/version/latest_version。

## 验证

4 项专项通过：中间/最新版本删除、版本空缺、拒绝最后单版本删除、继续上传不复用编号、旧修订拒绝、相邻导航元数据、仅目标依赖阻断、暂停绑定、分享竞态、原订阅下载、Key 撤权回执以及已填充旧数据的 0059 回填。日志 /tmp/palsproxy-version-delete-target.log。

10 项兼容定向通过：原上传、不可变存储、目录/依赖分页与整资产删除，日志 /tmp/palsproxy-version-delete-compat.log。完整回归 385 项通过，0 失败/跳过，日志 /tmp/palsproxy-version-delete-tests.log。

最终检查和构建通过，日志 /tmp/palsproxy-version-delete-{check,build}.log。末次文案细化后，三个中英桌面/手机浏览器流程通过，日志 /tmp/palsproxy-version-delete-final-browser.log：单版本删除、原整资产删除、版本目录/代码页。真实页面验证了依赖与共享阻断、取消、删除成功后丢响应同键核对、详情跳过空缺、删除最高版本后返回可读版本、最后版本引导、再次上传得到 4，以及订阅高级设置从 1 跳到 4/返回 1 时线上订阅仍绑定 1、原链接可下载。没有修改手工数据库或部署。

## 视觉

截图 /Users/revol/Documents/Codex/2026-10-29/wo/asset-version-deletion-{versions,bound,shared,ready,gap,last,appended,binding-gap}-{zh-CN,en}.png，另有 uncertain-en。已查看桌面版本列表、英文手机共享阻断/可删除确认与高级绑定版本 4，布局和按钮可达，Neutral 与双 P 延续统一组件。删除按钮位于每行使用情况旁，手机自然换行；版本标签改为“最新可用”，不误称已经被删除的最高编号仍可读。

另由原目录浏览器重新采集 asset-library-demo-{zh-CN,en}.png。演示没有单版本删除或非连续编号流程，外层布局作为参考，生命周期按定稿资源语义与真实结果验收。

## 剩余

整资产和单版本删除主线均已有证据；D17/D18 尚需完整跨页/分页/错误与授权状态矩阵。A4 的生成自动更新、处理后输出变化等仍待完成；A0–A3 待验及 A5–A8 原范围保留，全计划不关闭。
