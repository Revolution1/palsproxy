# D25 本人登录会话列表

本轮交付真实会话读取与列表，D25 保持进行中。页面规格要求资料、安全登录方式、会话和退出其他会话，敏感操作遵循近期认证；当前未实现退出其他会话动作。

## 数据与 API

迁移 0048 为 sessions 增加独立的 32 位随机 public_id，用于展示及分页。为兼容旧登录写入的 affected-row 检查，使用重建表的默认值机制，无触发器更新。保留原 token_hash、成员、方法、版本、时间和撤销状态，原成员/到期索引重建，新增唯一公开 ID 与排序索引。升级测试逐字段比较旧凭证和状态，并验证旧式 INSERT 可继续登录。

GET /api/v1/auth/sessions（listMySessions）仅本人浏览器会话可读，复用现有 principal 认证边界，API Key 无权。返回独立 ID、登录方式、登录/到期时间、当前会话标记和全量 total/other_sessions，private,no-store。最多 50 条，按 created_at/public_id 降序，next_cursor 为时间与公开 ID 的组合；未知查询参数拒绝。

统计和分页在同一 D1 batch 内，最终重查当前身份。过期、撤销、登录方式禁用、政策代次不一致、密码版本失效和停用成员的会话不计入。不会暴露 token/token_hash、邮箱、原始 IP 或其他成员数据；这些是有效登录会话，不是在线设备或代理连接。

SessionRepository 负责查询，SessionService 校验游标与输出，路由只负责身份和协议。认证契约与 OpenAPI 同步。

## 页面

Account 组合独立 SessionList，查询按本人 ID 与游标隔离。桌面三列、手机纵向卡片，当前会话使用 Badge，帮助说明通过 HelpTip，刷新和翻页复用成熟按钮与 Pager。所有文案走中英文与 Intl。标题与帮助按钮分开，避免辅助文本混入标题的可访问名称。

已查看 account-sessions-{zh-CN,en}.png，目录 /Users/revol/Documents/Codex/2026-10-29/wo。真实数据为两个 GitHub 测试会话；手机无横向溢出。演示账户页目前只有基本资料卡，安全细节以页面规格为准，本轮未声称完成演示/真实全页成对验收。账户整体较长，下一步将随安全操作一起整理资料与安全层级。

## 测试与边界

- 52 个本人会话全量与两页一致，仅一个 current；其他成员隔离，匿名和 API Key 拒绝。
- 撤销、过期、代次错误、密码登录关闭后重开不复活；配置切换按 AUTH_CONFIG_REVISION 递增。
- 迁移不改变旧凭证；旧式写入获得新 ID，最终事务拒绝已撤销的 Principal。
- 中英文真实浏览器查看两会话，撤销另一个后刷新仅余当前。

迁移仅在隔离数据库应用，人工预览数据库尚未应用 0048。下一步完成近期认证、确认与退出其他会话、撤销后旧凭证拒绝、失败/重复请求恢复，然后完成 D25 全页布局与截图对照，再进入 D26。

## 验证结果

pnpm check、pnpm build 通过；最终完整回归 332 项通过，日志 /tmp/palsproxy-sessions-final-all.log。会话定向三项通过，/tmp/palsproxy-sessions-final-targeted.log；中英文浏览器流程通过，/tmp/palsproxy-sessions-browser-verified.log。截图发现英文单数显示为 sessions，已改用 i18next 分别处理总会话/其他会话单复数，后续截图与浏览器复核见 /tmp/palsproxy-sessions-browser-final2.log。
