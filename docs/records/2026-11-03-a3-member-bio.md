# A3 公开简介

## 用户任务与实现

对应 D14 与 D25。本人在我的账号编辑昵称与简介，显式保存；圈内成员在目录卡片和现有资料弹层查看简介。新增共享 memberBioSchema，最多 280 字，去除首尾空白；以纯文本渲染，保留换行与长词折行。网站使用现有 Textarea，未保存简介纳入离开保护，提交期间字段锁定。

PATCH /me 增加可选 bio，省略保留原简介，空字符串清空。旧昵称调用继续可用。身份读取与成员目录包含 bio，公开响应仍与邮箱、安全会话分离，后台安全字段保持原授权。OpenAPI 从契约产生新字段，skill 与范围说明同步。数据库迁移 0046 为旧成员设空简介，未修改人工预览数据库，升级该实例前仍需应用迁移。

## 验证覆盖

member-profile.test 验证默认空值、保存、昵称旧调用、清空、长度边界、错误类型、只读 Key 拒绝和 profile:write Key 修改本人。公开响应仅含 id/display_name/bio/role。追加迁移测试在已有四位成员的数据库移除新列再应用迁移，核对身份/角色/状态/版本保持一致，随后真实 API 可写。

member-profile-browser 验证中文桌面、英文手机经账号页面保存、刷新恢复、目录显示及另一普通成员读取。合成 HTML 标签以文本显示，页面没有执行其中的脚本。目录原筛选浏览器同步回归。

## 视觉复核

截图位于 /Users/revol/Documents/Codex/2026-10-29/wo/member-bio-{zh-CN,en}.png 与 member-bio-form-{zh-CN,en}.png。首批目录两张已检查，卡片增加简介后保持头像/名称、简介、操作的顺序，手机内容完整。主布局基线沿用已有成员目录成对截图；本次简介样例包含安全验证文本，与演示简介内容不同。

表单截图发现旧 instance-form 的标签间距过大且桌面铺满整行，已将资料表单改为 max-w-xl 字段分组，标签与控件相邻，保存与取消并排。追加取消零写入、仅修改后可保存和成功提示随新草稿失效。最终两张表单截图已重看，中文桌面和英文手机字段及按钮完整可读。最终 pnpm check、pnpm build、308 项完整回归、两项资料/迁移定向测试和两项浏览器通过。日志为 /tmp/palsproxy-bio-check.log、/tmp/palsproxy-bio-build.log、/tmp/palsproxy-bio-tests-final.log、/tmp/palsproxy-bio-migration-final.log、/tmp/palsproxy-bio-browser-final2.log。头像、分组标签、可见分享数量与资料 Drawer 仍待实现，D14/D25、A3 和总计划保持未完成。
