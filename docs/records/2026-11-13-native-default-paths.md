# 默认路径收敛实施与验证

2026-11-13，B1批次。目标是移除已撤回的外置前提，复用现有业务，不新增服务、依赖、兼容分支或云端资源；未提交、推送、正式部署或修改数据库。

## 已实现

- 来源抓取改为Workers原生fetch。沿用HTTPS URL与请求头契约，12秒总超时、最多3次重定向、1MiB解码后正文上限；跨origin后清空自定义头且不恢复。平台负责DNS/TLS，不再自建IP固定/容器/抓取器服务。错误不回显URL、凭据或上游正文。
- 删除中央探测API、任务提示、Cron lane、执行器适配及页面操作；Agent不再轮询探测任务。健康读取现有Agent观测及新鲜度，没有独立观测的层明确未验证。Agent CLI退出probe/probe-serve/fetcher/issuer服务命令；历史内核探测测试库与历史迁移仍保留，不声称所有含probe的内部代码都已删除。
- 产品签发只走原生ACME。external-test配置/HTTP转发移至测试替身，原有签发、恢复、授权和回执契约继续验证。
- Worker数据库运行入口仅D1与Supabase HTTPS RPC；删除直连/Hyperdrive入口及示例，运行配置拒绝旧transport。原生PG驱动仍供迁移和必要契约测试。
- 同步部署、Agent操作、公开API/skill与四条Cron配置。未触碰已有远端资源或历史数据库。

## 验证与修正

- 集中JS一次：910项，900通过、7失败、3可选跳过，约580秒。失败均来自已退役行为的测试夹具/断言：5项工作流未使用测试签发替身、1项仍配置probes Cron、1项期待抓取器未配置。修正后工作流/预算专项13项通过，抓取失败历史专项1项通过。保留原失败记录，未重跑全量或改称全量零失败。
- Go全包首次仅两包编译失败：命令入口未使用time导入、已退役中央探测集成桥仍调用SyncProbes。删除残留后这两包专项通过；其余包首次已通过。
- 原生抓取/控制交换/健康/调度专项11项通过；原生签发与恢复/配置专项25项通过。原生fetch两份跨进程工作流已取代Go外置抓取桥，测试上游为合成响应，不冒称真实公网TLS验收。
- 类型检查、前端构建、Worker dry-run打包、skill导出通过。构建仅现有use client指令告警。
- 浏览器：节点健康双语、移动端布局、失败恢复、新鲜度和深链接通过；来源请求头保存/替换/清空、跨origin显式处理、脱敏及双语通过。修正旧测试的刷新窗口与刷新后页面修订等待，未修改产品限流规则。使用已安装Chromium，未下载工具。已检查截图，文件位于忽略目录work/screenshots/b1-native。

本地日志：/tmp/palsproxy-b1-full.log、palsproxy-b1-regression-fixes.log、palsproxy-b1-history-fix.log、palsproxy-b1-agent-full.log、palsproxy-b1-agent-fix.log、palsproxy-b1-check-last.log、palsproxy-b1-build.log、palsproxy-b1-bundle.log、palsproxy-b1-browser-fixed.log、palsproxy-b1-headers-browser-confirm.log（后续文件同/tmp目录）。

## 范围边界与下一步

B1代码和本地集成已收敛，云端原生抓取及最终发布候选部署未执行，真实Free容量未签收。B2/B3的Supabase完整业务仍是主要开发量；当前capabilities继续屏蔽未实现入口。

B4有界代码核查：默认entry.ts已经使用QuickJS/WASM隔离器，不能误报必须新建Worker Loader或外部执行平台。已有2026-11-08远端预览15项和资源恢复证据，但该记录明确未证明Free每请求CPU预算；现存脚本关闭也不代表功能已完成。不重复造隔离服务，后续仅补当前入口预算与业务集成缺口。

## 后续同轮修正

有界核查确认并修复脚本入口缺口：原entry.ts只在HTTP fetch初始化QuickJS，scheduled和后台DO未注入。现在三个入口使用相同开关和执行器，复用现有BackgroundTaskRunner，不新增服务。真实workerd/SQLite DO用合成Trojan来源生成脚本过滤订阅成功，HTTP/后台脚本专项9项通过；类型和Worker打包通过。未启用正式脚本，Free CPU预算仍不因此通过。

进入B2前清理违反首版约束的来源旧索引回填：删除每次来源操作扫描历史快照并重建旧索引的逻辑，停止产生多余v1身份别名。保留当前v2账号识别、已退役凭据的预算关联及缺索引拒绝分发。专项41项40通过、1旧回填预期失败；该用例改为验证普通请求不隐式迁移且缺索引持续拒绝分发，定向通过。没有清理或转换现有测试/正式数据库。日志/tmp/palsproxy-current-source-model.log与-fix.log。
