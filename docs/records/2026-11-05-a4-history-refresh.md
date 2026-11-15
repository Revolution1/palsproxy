# A4 更新记录刷新失败状态

从用户视角复核发现：更新记录读取失败后，查询缓存仍保留两条旧记录，其中包含“当前配置”及对比/恢复入口。错误提示和旧成功状态同时出现，会让用户误以为这些资料仍已通过当前读取检查。失败操作记录存在相同问题。

修正仅限订阅历史三个面板：配置历史、失败操作记录在读取错误时隐藏缓存行；这两个面板与来源同步面板同时停用缓存中的下一页入口。保留重新检查及返回首页能力，读取成功后正常恢复。没有全局改变 QueryView 的缓存行为，也没有改动配置保存、历史恢复或来源授权服务。

## 验证

- 修改前浏览器断言稳定复现：刷新返回 503 后仍显示 2 条旧记录，期望为 0。日志 /tmp/palsproxy-history-stale-before.log。
- 修改后检查、构建通过，日志 /tmp/palsproxy-history-stale-check.log 与 /tmp/palsproxy-history-stale-build.log。
- 三项真实浏览器流程通过：历史列表/分页、历史比较及来源同步。覆盖中英桌面/手机、503 与 403 后隐藏旧数据、重新检查恢复和有下一页时禁止使用过期游标。日志 /tmp/palsproxy-history-stale-browser.log。
- 实际查看 subscription-history-refresh-error-zh-CN.png、subscription-failures-refresh-403-en.png 和 subscription-history-demo-en.png。沿用既有卡片、间距、双 P 品牌和 Neutral；错误在相应卡片中反馈，手机内容正常换行。演示历史只是示例记录，真实页面区分已保存配置、未应用修改和来源同步，不能为了视觉一致合并业务口径。
- 完整回归 385 项通过，0 失败/跳过。日志 /tmp/palsproxy-history-stale-tests.log。

## 未完成边界

本次未实现订阅自动生成记录。来源同步成功不等于处理后的订阅配置已更新，也不代表客户端已下载。A4 自动生成/处理后节点差异、完整矩阵与 A5–A8 仍在计划内；不关闭 A4 或全计划。
