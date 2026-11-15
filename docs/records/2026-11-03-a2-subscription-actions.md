# A2 订阅列表操作

## 实现

D02 的更多菜单接入复制为新、暂停/恢复及删除。菜单使用现有 shadcn DropdownMenu，确认复用 ConfirmAction，增加可选受控打开方式及关闭焦点接口，原调用方式保持兼容。复制弹窗复用版本化表单、校验、冲突和草稿保护。没有编辑时取消可直接关闭，输入修改后取消按现有未保存流程处理。

cloneSubscription 与 deleteSubscription 接入契约、OpenAPI、能力及 skill。复制复用原校验与创建事务，不另造生成链路。事务同时核对原订阅版本、Key read/创建权限、来源和固定代码依赖，返回新订阅概览所需安全数据。复制的新记录为私有/已启用、成本为空、仅一个新默认链接，这是本次明确采用的复制范围。模板/脚本版本及节点选择保留。

删除绑定当前 revision，级联移除命名链接并清理所属成员 Keys 的对应授权 ID。来源及历史 IP 预算保留，旧链接与已解析的在途请求仍经过最终授权检查而失效。没有通过删除来重置名额。现有创建回执在资源删除后不可用。

## 验证

定向原订阅及新动作共 12 项通过，随后四项新动作专项通过，补充固定模板版本复制及 OpenAPI 检查。覆盖并发幂等复制、原订阅保持、固定节点选择、新旧令牌独立、成本不复制、依赖失效、权限/创建授权、原订阅在途变化回滚、删除全部链接和最终分发拒绝、名额保留及 Key 授权清理。

浏览器第一次在复制跳转等待时超时，后续隔离复测通过，未据超时缩减验证范围。后续四组串行浏览器流程通过，覆盖新菜单动作、命名链接、既有概览/记录/确认和成对截图。英文数量文案调整后再次通过完整菜单流程。pnpm check、pnpm build、288 项完整回归通过。日志为 /tmp/palsproxy-a2-actions-check.log、/tmp/palsproxy-a2-actions-build.log、/tmp/palsproxy-a2-actions-tests.log、/tmp/palsproxy-a2-actions-browser.log 和 /tmp/palsproxy-a2-actions-final-browser.log。

## 截图与后续

截图输出目录为 /Users/revol/Documents/Codex/2026-10-29/wo。subscription-actions-menu-{zh-CN,en}.png 和 subscription-actions-delete-{zh-CN,en}.png 分别记录菜单与影响确认。subscription-pair-list-{demo,live}-{desktop,mobile}.png 对照同角色相同尺寸列表，演示数据与测试夹具数量不同。

列表四张成对截图及四张菜单/确认截图已查看，手机菜单与确认按钮均位于可操作范围，标题/状态/更多按钮没有横向溢出。演示列表尚未绘制规格中的更多菜单，真实版按页面规格补齐。新菜单与默认复制/查看主操作分开，卡片沿用共享 Logo、主题和结构。状态说明区分全订阅暂停与单链接停用，复制和删除都不把节点源视为订阅的附属所有物。

A2 尚需选择规则/输出别名、原位添加剩余路径、更多异常与并发状态及逐项复核。A4 高级/历史和 A3–A8 继续按完整计划交付，本次不关闭整体目标。
