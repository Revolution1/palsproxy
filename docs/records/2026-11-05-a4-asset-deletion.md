# A4 整个资产删除与依赖确认

## 用户任务

D17/D18 生命周期要求先解除依赖再删除。此次贯通删除整个私有模板/脚本：检查全部版本、订阅绑定和共享状态，明确确认，原子删除并返回目录。暂停订阅也阻断；已有独立副本保留；旧历史引用失效在确认中明确说明。不以整资产删除替代后续单版本删除。

## 实现与并发规则

GET /recipes/{id}/deletion 返回 revision、version_count、has_subscriptions、published_version、can_delete。依赖对象名称仍走既有授权分页 API，受限 Key 只能得知阻断存在，不能越权读取名称或数量。

DELETE /recipes/{id} 使用 If-Match、Idempotency-Key 和当前 recipes:write/ID 范围。领域服务检查可删除性；repository 同一事务重验所有者、凭据、Key scope/range、修订、订阅绑定及共享，再删除策略/密文版本/资产、写审计与回执、清理失效 Key ID 授权。0058 的临时 guard 仅存在事务内，直接 SQL 删除版本仍被不可变触发器拒绝；失败回滚，未留下 guard。历史记录不被删除，原有来源、独立副本和已解绑订阅链接不变。

删除回执只用于原凭据绑定的删除操作。资产已不存在，回执不依赖已清理的 ID 授权，但当前 Key 写 scope 和凭据仍须有效；上传/复制回执不改用此逻辑。复用现有加密回执，不增加可伪造的成功标记。

网页复用 ConfirmAction、共享命令 hook 和依赖列表，锁定已查看修订。冲突禁用确认，要求重新检查；丢响应锁定原请求进行同键核对。最初依赖 Sheet 嵌套在 AlertDialog 内被遮罩挡住，真实浏览器发现后改为确认框内滚动列表，复用查询/分页模块，未调整全局层级来掩盖交互问题。

## 验证

- 初始定向 5 项通过：所有者隔离、共享/暂停订阅阻断、两个版本整资产删除、独立副本保留、并发新绑定拒绝、修订冲突、幂等仅一条审计、迁移保留密文和原不可变写保护。
- 完整回归 381 项通过，0 失败/跳过，日志 /tmp/palsproxy-recipe-delete-tests.log。
- 最终修正内嵌依赖及 Key 授权清理后，检查/构建通过，8 项删除/存储/上传定向通过（包含清理后回执核对与撤销写 scope 拒绝），日志 /tmp/palsproxy-recipe-delete-final-target.log。完整回归发生在最终这两处修正前，不以旧全量结果代替末次专项。
- 最终两个中英桌面/手机浏览器流程通过，日志 /tmp/palsproxy-recipe-delete-final-browser.log。实际验证阻断列表、取消不删除、解除绑定、并发上传导致 409、明确重新检查后删除、实际删除后丢响应的同键核对、唯一审计、原订阅链接仍可下载；既有资产版本/类型/代码页同步回归。
- OpenAPI 的 200、If-Match 和 Idempotency-Key 已验证；skill 与业务/模块文档同步。未迁移手工预览库，未部署。

## 视觉证据

截图 /Users/revol/Documents/Codex/2026-10-29/wo/asset-deletion-{blocked,dependencies,ready,conflict,uncertain}-{zh-CN,en}.png，conflict 仅中文、uncertain 仅英文。已查看英文手机依赖阻断/未知结果与中文桌面确认，按钮可触达、依赖内嵌滚动，采用统一 Neutral 和危险操作色。另重新采集 asset-library-demo-{zh-CN,en}.png 作为外层布局/品牌基线；演示没有完整删除交互，删除语义依据规格和真实 API/浏览器结果验收。

## 剩余

单独删除版本（含最新版本和版本号单调性）、完整生命周期异常矩阵、订阅生成自动更新和处理后输出变化继续；D17/D18、A4 与全计划未关闭。A0–A3 待验及 A5–A8 范围保持完整。
