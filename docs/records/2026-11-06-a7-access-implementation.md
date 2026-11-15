# A7 注册与访问实施批次

对应原计划 `/admin/access` 与[完整字段契约](2026-11-06-a7-access-contract.md)。保持原范围，未开放公开注册。

## 已接通

0090迁移保存独立站点策略，认证表保留环境快照和有效开关。保存具有owner/当前凭证/scope/配置版本/站点版本事务保护；拒绝关闭当前浏览器方式或最后一个真实owner登录途径。禁用和重启改变epoch，旧会话不能复活。

邀请期限、成员上限、会话期限、Key上限、普通成员邀请权限均有实际执行点。邀请创建与响应使用同一截止时间；接受邀请在事务内检查人数、创建者和当前策略；会话数据库与Cookie同期限；Key创建事务检查当前上限。普通成员可查看/撤销自己的历史邀请，仅策略允许时创建/恢复；增加受限read/write scopes，兼容旧manage scope。

真实管理页和个人邀请入口已接通，共享表单版本/未保存保护、双语、组件库控件；个人Key表单读取当前期限范围。静态公开注册关闭说明，管理员只读，owner可保存。环境关闭/未就绪的登录控件标明限制。

OpenAPI、capabilities所用契约与repo skill同步。访问策略变更写真实请求关联审计；未迁移人工预览库、未部署。

## 验证证据与边界

- 原认证/邀请测试在首次定向批次通过；新增策略测试最初因测试If-Match未加引号而失败，修正后真实策略与原circle定向15/15通过：`/tmp/palsproxy-access-policy-tests.log`。
- 并发最后名额、防自锁、owner Key修改、关闭/重启后旧会话失效和邀请预览3/3通过：`/tmp/palsproxy-access-final-targeted.log`。
- 中文桌面/英文手机保存及刷新、普通成员不可创建邀请提示2/2通过：`/tmp/palsproxy-access-browser.log`。截图 `admin-access-zh-CN.png`、`admin-access-en.png` 已查看，位于 `/Users/revol/Documents/Codex/2026-10-29/wo/`。随后修正复选框与文本间距及新增scope文案；最终双语2/2复验通过（13818ms，`/tmp/palsproxy-access-browser-final.log`），最终截图及 `admin-access-demo.png` 已查看。保留全部原定字段，真实页在桌面使用两列以减少表单长度，手机单列；统一双P与Neutral。
- 本批单次完整回归结束：548项中546通过、2条旧契约断言失败（828718ms，`/tmp/palsproxy-access-full.log`）。两条分别仍要求普通成员名单403、邀请创建只允许manage scope，已按新需求更新并保持本人隔离/脱敏检查，定向2/2通过（`/tmp/palsproxy-access-contract-regression.log`）。没有重跑第二套完整回归，也不把原日志改称全绿。
- 旧库升级1/1通过（`/tmp/palsproxy-access-upgrade.log`）：真实旧表重建后执行0090，正常凭证继续有效，既有期限/撤销状态完全保留。部署恢复SQL的独立1/1复验通过（`/tmp/palsproxy-access-recovery-final.log`）；[恢复手册](../access-recovery.md)和SQL已落库，没有执行任何真实部署恢复。
- admin只读、owner冲突保留草稿/取消零写入、成员邀请创建及动态Key期限的浏览器边界通过。截图发现手机表格隐藏操作后，改为手机卡片/桌面表格，复用操作逻辑；非创建者不显示不可用的恢复按钮。最终受影响浏览器3/3通过（27970ms，`/tmp/palsproxy-invitation-layout-final.log`），类型检查/构建通过，最终手机卡片截图已查看。
- 真实部署配置与供应商登录、跨页全站A8验收继续保留；当前结果不代表A7全部页面或全计划完成。

整体进度仍为60%暂估，不代表逐项完成率；本批补实现但不降低原验收范围。
