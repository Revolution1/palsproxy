# A3 分享成员资料与逐人停止

对应 D16，复用 D14 公开资料契约和 Sheet。使用明细中的成员姓名改为链接按钮，从我的分享卡片及来源详情均可打开公开资料，关闭后恢复原按钮焦点。

## API 与模块

新增 getPublicMember，GET /api/v1/members/{id}。普通有效成员可读取其他有效成员公开资料，API Key 需 members:read。复用 CircleRepository.members 的投影和有效成员过滤，精确 ID 在数据库筛选；不会分页扫描整个目录。响应以 publicMemberSchema 再校验，不含邮箱、状态、会话或私人配置。停用/不存在成员返回 404，响应 private,no-store。

Key 的分组标签仍受 groups:read 和组范围约束，分享数受 sources:read 和来源范围约束。公开资料读取遵循公开目录规则，members 管理资源范围用于管理动作。OpenAPI、capabilities 的既有聚合自动包含新操作。

MemberDetails 在打开时读取当前资料，目录和使用表复用同一模块。Sheet 处理加载、失败、关闭和焦点；内部 MemberDetailsContent 负责公开资料与可见分享列表，保持已有布局。来源权限和停止操作仍使用现有 SharingReview/StopSourceSharing。

## 用户流程验证

中英文浏览器从我的分享展开成员，点击 Bob，查看公开资料后 Escape 关闭，焦点回到 Bob。随后取消逐人停止确认，旧链接仍有效；再次确认后 Bob 被排除，旧链接返回 409，Alice 的链接保持 200。之后整源停止，Alice 链接也被撤销。原目录资料抽屉到订阅创建流程回归通过。

资料接口测试验证与目录输出一致、字段白名单、匿名/缺 scope 拒绝、Key 元数据裁剪、无效 ID、停用成员及 OpenAPI。数据库与账号均为隔离测试资源，无新迁移和人工预览数据修改。

截图位于 /Users/revol/Documents/Codex/2026-10-29/wo，my-shares-member-{zh-CN,en}.png 展示桌面/手机抽屉，my-shares-excluded-{zh-CN,en}.png 展示逐人停止后状态。来源卡片与定稿对照沿用 [统计与明细记录](2026-11-04-a3-my-shares-summary.md)。

## 余项

D16 继续明细跨页、未知节点及普通分享者状态矩阵复核。D25/D26 和 A4–A8 继续按总计划交付，本记录不关闭整个 A3。

## 验证结果

pnpm check 与 pnpm build 通过。完整回归 328 项通过，日志 /tmp/palsproxy-member-detail-all.log。目录和我的分享两项中英文浏览器通过，日志 /tmp/palsproxy-member-detail-browser-final.log；追加停止后截图流程通过，日志 /tmp/palsproxy-share-member-shots.log。已检查桌面/手机资料抽屉，以及中文停止后双成员状态截图，当前绑定数仍包含被排除但尚绑定的成员，授权状态单独展示。
