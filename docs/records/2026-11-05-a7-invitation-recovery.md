# A7 邀请恢复契约（实现前约束）

对应原计划 /admin/invites 的关闭后安全恢复需求，不增加邀请权限或延长有效期。

- POST /api/v1/invitations/{id}/reveal，只允许当前有效管理员的新鲜浏览器会话（十分钟内登录），API Key 不接受。
- 必须为邀请的 created_by。仓储 addInvitation 将当前 Principal.id 写入 created_by，与加密创建回执在一次 write 中提交；现有更新只有 consumed_at/revoked_at，不存在换创建者入口。因此复用此归属事实，无需为这项操作扩展全局回执表。
- 仅取对应 invitation 资源的原创建回执，同时复核当前身份、created_by、邀请未使用/未撤销/未过期以及回执 expires_at。24 小时回执期不因恢复延长；邀请本身有效期为三天，两者分别展示。
- 复用 seal/unseal 的原 AAD purpose，抽取共享解码函数；不复制密码算法，不重新签发邀请，不返回其他操作回执。
- 响应 no-store；界面显式显示/复制，关闭清除当前明文，不写本地持久存储。恢复不可用时明确提示撤销旧邀请后重新创建，不自动重发。
- 验证本人恢复、其他管理员/成员/Key拒绝、旧会话拒绝、撤销/使用/双重过期、原密文不改变、无令牌列表泄漏和恢复窗口之外的界面路径。

当前仅已核实并明确契约，接口和页面尚未实现，不能作为完成项计入进度。

## 实施更新

已接入 invitationReceipt 查询、共享 decodeReceipt、revealInvitation 服务/路由与契约，以及独立恢复弹窗。关闭重置 mutation，gcTime=0；列表不含链接。skill 已区分新鲜会话恢复与 API Key 原请求幂等重试。

定向测试 2/2 通过（8034 ms，/tmp/palsproxy-a7-invite.log）：创建者恢复原内容、响应 no-store、其他管理员/成员/Key 拒绝、撤销后拒绝、邀请过期/使用/回执过期拒绝、超过十分钟会话拒绝。类型检查此前通过；浏览器关闭清理、列表刷新与双语截图仍需验收，本文开头约束继续适用。

浏览器集中复验：补齐遗漏的 inviteAdmin/memberAdmin 词条后，中文桌面与英文手机 2/2 通过（23485 ms，/tmp/palsproxy-a7-browser.log），覆盖筛选刷新、显示原链接、关闭清理与重新打开不保留秘密。已查看 admin-users-zh-CN.png、admin-invites-en.png。截图发现筛选宽度过大、邀请卡片贴合，已调整桌面筛选宽度和卡片间距；手机宽表需横向滚动，后续仍需对照演示审查。新增定向词条检查通过。没有据此关闭全部 A7。

## 2026-11-06 并发加入复核

复用 auth.test.ts 的真实 Auth/GithubService 与数据库路径：两个不同 GitHub 身份同时消费同一邀请，只有一个完成加入，并检查新增成员、会话、原身份邮箱不可接管及失败事务回滚。重新执行1/1通过，日志 `/tmp/palsproxy-a7-invitation-race.log`。供应商适配器为测试替身，不代表外部GitHub环境验证；没有重复新建一套邀请业务。

同批管理分组入口复用A3完整影响流程，从 `/admin/groups` 验证取消零写入、旧预览冲突后重新预览、确认删除/新增成员、扩大分组不自动批准来源分享。中文桌面/英文手机覆盖，合并站点设置测试3/3，日志 `/tmp/palsproxy-a7-group-site-browser.log`；截图 `admin-group-impact-zh-CN.png`、`admin-group-impact-en.png`。这证明管理入口复用现有服务，A8跨站验收仍保留。
