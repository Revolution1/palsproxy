# A4 自动生成检查与独立结果记录

已接通现有 Cron → 有界任务领取 → 当前订阅编排校验 → 独立结果记录 → 只读 API → 更新记录页面。此能力对整份保存配置执行真实来源选择、别名、固定模板/脚本和渲染校验，不把来源同步状态当成订阅结果，也不声称客户端已经更新。

## 用户流程与模块

- 创建/修改订阅仍是原有单次保存，不增加发布或设备前置步骤。定时任务检查启用订阅，结果未变只更新时间；页面可刷新读取，显示等待、进行中、通过、失败或暂停。
- 结果变化事件记录节点数量及处理后的新增/移除/改名；第一次没有自动结果基准时明确说明。仅名称/成本等不影响输出的改动不重复刷历史。失败恢复会有新事件。
- SubscriptionGenerationService 复用 SubscriptionOutput.prepare、固定资产读取、compileStoredRecipe、renderMihomo 和安全节点投影；SubscriptionGenerationRepository 负责租约及最终事务，SubscriptionGenerationHistory 负责读取。前端仅组合现成组件与共享契约。
- 0061 新增状态和结果表，不改原订阅密文、历史或链接。每轮最多初始化 100 份状态、领取 5 个任务，租约 120 秒，完成后至少 300 秒再到期；当前五分钟 Cron 是检查机会，不保证每份订阅五分钟内完成。
- GenerationPrincipal 绑定成员、订阅修订和短租约，不持有会话、API Key 或下载凭证。来源仅限已保存绑定且当前可读，固定资产不能升级。最后提交重查成员、订阅、租约、来源权限/状态、托管节点及固定资产。
- 内部任务不能调用用户写入、IP 准入、凭证分发或使用记录。失败只存稳定错误代码；完整 YAML 不保存或返回，只用于渲染验证和带密钥指纹，安全节点投影加密。过期执行者只能释放自己的旧租约，不能清理替代任务。
- GET /subscriptions/{id}/generations 需 subscriptions:read 与对应资源范围，返回安全状态和分页事件。普通成员及 owner 都不能读取别人的记录；Key 实时检查权限。OpenAPI 与产品 skill 已同步。

## 证据

- 7 项专项覆盖实际 scheduled 入口、输出去重、脚本筛选、任务重入/过期/重放、越界来源、禁止分发/写入、来源变化、暂停、成员停用、共享撤回竞争、Key 范围、分页和 0061 有数据迁移。最终日志 /tmp/palsproxy-generation-final-target.log。
- 完整回归 395 项通过，0 失败/跳过，/tmp/palsproxy-generation-tests.log。末尾租约释放修正后检查/构建与上述 7 项专项再通过。
- 三项中英桌面/手机浏览器流程通过：自动检查状态与失败恢复、原配置历史、保存输出差异。/tmp/palsproxy-generation-browser.log。自动检查专用错误文案修正后浏览器再次通过，/tmp/palsproxy-generation-final-browser.log。
- 已查看 subscription-generation-success-zh-CN.png、subscription-generation-failed-en.png 与 subscription-history-demo-zh-CN.png。保持双 P、Neutral、侧栏、页签和卡片间距；新增真实自动结果分区，不复制演示的示例成功。截图发现通用“必选来源不可用”文案包含 IP 名额原因，已换成自动检查专用说明，最终手机截图复核通过。
- 检查/构建日志 /tmp/palsproxy-generation-check.log、/tmp/palsproxy-generation-build.log。未迁移人工预览数据库，未部署或创建云资源。

## 剩余验收

订阅概览的自动状态摘要、主动请求重新检查的 API/页面流程、更多任务积压/托管/隔离运行边界及真实 Cloudflare 定时验证仍待完成。刷新记录不等于主动运行。A4 完整矩阵、A5–A8 与先前未关闭项继续保留；本记录不关闭全计划。
