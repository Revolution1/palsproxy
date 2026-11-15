# 服务器列表监控与选择

列表页可直接查看一台服务器的流量、在线成员和主机资源观察，复用详情页 MachineMonitoring 与现有 API，不另建监控数据源。行内监控入口、选择弹窗和详情链接分别承担切换观察对象、搜索全部授权服务器和进入管理流程。

显式选择以 monitor 保存到 URL，刷新恢复；列表搜索、分页、清除筛选不改变显式选择。未选择时默认当前列表首台。选择弹窗复用组件库 Dialog/Input/Button 和 QueryView/Pager，通过原有授权 API 搜索分页，覆盖超过 50 台的目录，不把首批结果误当全部服务器。切换服务器卸载旧节点/时间范围状态；无权读取服务器时隐藏监控并允许重新选择。节点读取失败隐藏旧节点相关曲线。

桌面和手机截图对照了演示的服务器列表与运行监控区。修复英文页签撑宽手机、行内名称/监控按钮无间距、选择卡片段落额外留白及列表页监控页签与详情样式不同。继续使用 Neutral 与共享双 P 品牌。演示中的全局汇总、全部节点聚合、连接耗时等尚不具备完整真实数据，不用虚构图表补齐，仍属于 A5 待办。

验证：pnpm check / build 通过；pnpm test 完整 411 项通过（/tmp/palsproxy-monitor-tests.log）。三个浏览器流程通过（/tmp/palsproxy-monitor-browser-verified.log），覆盖中英桌面/手机、列表筛选/刷新、52 台分页选择、搜索、深链接恢复、切换后页签状态复位、外部私有服务器不可读及选择恢复，详情页复用监控仍通过。列表上报资源采样的追加验证另记录结果。

截图位于 /Users/revol/Documents/Codex/2026-10-29/wo：machine-filters-{zh-CN,en}.png、machine-monitor-demo-{desktop,mobile}.png。当前页不自动更新整台服务器授权状态；API 每次读取仍执行授权。没有修改本地预览数据库、部署或提交。D19/A5 和 A0–A8 全计划保持未完成。

追加验证通过：四次资源心跳经正式接口写入，列表主机资源页实际渲染 CPU 曲线，中英桌面/手机浏览器通过（/tmp/palsproxy-monitor-sampled-browser.log）。截图 machine-list-monitor-{zh-CN,en}.png；这是测试隔离实例的采样，不是外部生产服务器测量。
