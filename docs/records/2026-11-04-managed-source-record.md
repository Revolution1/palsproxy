# 自建来源复用服务器记录

对应 D16、D10 与 A5 的跨页面记录约定。依据页面规格“成本与流量记录补充”，自建来源展示服务器同一份成本/流量记录，维护入口位于服务器详情。

## 业务与兼容

SourceRepository 读取 managed 来源时，通过 machine_managed_sources 读取所属服务器 record。来源详情、来源卡片、我的分享和公开成员可见来源均复用该响应。授权仍按来源可见性执行，读取来源记录不授予服务器控制权。

自建来源 PUT /sources/{id}/record 返回 source_kind_mismatch；来源级 Key 无法通过此入口修改服务器。修改服务器记录继续要求 machines:write 和机器范围。一般 PATCH 来源保留兼容的显式 record 输入，但自建来源不得提交不同的记录。record 现可省略，省略保留现有记录；真实名称编辑器省略 record，避免修改名称携带过期金额。

读响应 record 仍必填。数据库层独立记录写入排除 managed，一般更新也不会改写 managed 的旧独立记录。服务器记录以当前机器版本保存，记录修改不改变 Agent desired_revision。

旧实例中已存在的来源独立记录保留原数据库值，展示以服务器记录为准。无删除、合并或猜测哪份金额更新的迁移；不将成本相加。若用户需要找回此前独立记录，可依据既有数据库备份查阅。本轮未修改人工预览数据库。

## 页面与模块

自建来源所有者和朋友均看只读摘要；所有者另有“管理服务器记录”入口，进入当前服务器设置分区。复用 ResourceRecordSummary、ResourceRecordEditor、MachineRecord 及既有 circle 查询失效机制，保持单一维护表单。中英文说明明确记录归属。

已检查中文桌面及英文手机截图，初版管理按钮横跨整行，随后改为内容宽度；记录数值复用成本摘要组件，减少重复排版和数字格式代码。截图位于 /Users/revol/Documents/Codex/2026-10-29/wo/managed-source-record-{zh-CN,en}.png。

## 验证覆盖

- 真实领域创建服务器/节点/共享来源，再用公开 API 更新机器记录，所有者、朋友和受限来源 Key 读取一致。
- 零值与清空、旧来源独立值保留、来源独立记录写入拒绝、一般 PATCH 改金额拒绝、名称更新与省略 record 保留记录、来源 Key 无机器修改权限。
- 中英文浏览器从来源详情进入服务器编辑，保存后重访来源详情、来源库、我的分享；朋友无维护按钮和输入框。
- 常规来源的 record 省略回归，旧显式记录请求继续覆盖；API/OpenAPI 与 skill 文档同步。

最终检查结果追加于下方。D16 继续逐项最终复核，A5 服务器整体页面、A8 外部环境与跨站验收保持开放。

## 最终验证结果

pnpm check、pnpm build 通过；最终全量回归 329 项通过，/tmp/palsproxy-managed-record-final-all.log。两个记录定向测试通过，/tmp/palsproxy-managed-record-targeted.log。最终自建记录与我的分享两项中英文浏览器通过，/tmp/palsproxy-managed-record-layout.log。布局调整后的桌面截图已复查，手机初版及后续浏览器成功均有记录；无部署或人工数据库迁移。
