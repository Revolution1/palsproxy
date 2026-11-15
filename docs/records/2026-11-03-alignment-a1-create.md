# A1 添加来源与表单恢复

日期：2026-11-03。对应 D09 的创建时 IP 策略、创建/更换上游表单，以及 D39 的字段错误、未保存与冲突恢复局部收口。D09 未整体关闭；指定导入格式、允许的请求头、周期刷新仍待实现，A2–A8 范围保留。

## 用户流程

添加来源仍为一个独立页面、一次保存。默认私有；URL/手动类型切换保留两份内存草稿，仅校验和提交当前类型，隐藏的另一类链接或节点密码不发给后端。名称、节点、记录和可选策略复用共享 Zod 契约和 React Hook Form；字段错误原位关联，折叠中的策略/记录错误自动展开。取消、侧栏跳转与浏览器离开沿用统一未保存保护，秘密不写浏览器持久化存储。

可展开“可选：分发 IP 策略”，设置 enabled/max_unique_ips/window_seconds 并与来源原子保存；默认未启用，未展开也不额外发送字段。相同上游账户或凭证的来源继续共享严格策略与历史，不能用新来源的宽松设置清除名额。保存后在“分享与限制”查看实际共同生效策略。URL 保存后仍以真实 remote.sync 显示后台导入，不将 201 视为导入或连通成功。

响应丢失或结果不确定时保留内容并冻结字段，提供“重试同一请求”，使用原输入和原 Idempotency-Key 确认已保存操作。若需更改内容，先返回来源库检查已保存来源，避免更换正文造成重复资源。浏览器验收实际让第一次 POST 提交到 Worker 成功，再主动丢弃响应，第二次获得同一来源，而非仅模拟未发送请求。

更换上游表单只写 URL，不读取或回显原值；空白不发替换，取消零写入。校验/抓取失败保留新输入，已存 URL 与节点不变；任务失败也刷新安全同步摘要。并发写入时保留草稿，明确核对后继续；针对不可读秘密的表单不能因公开字段相同就自动推进版本基线。`useVersionedForm.conflictOnRevision` 用于上游 URL 和节点密码编辑，其他表单默认行为保持。明确保留草稿后清除已处理的错误提示，不自动保存。

保持 shadcn Neutral、库组件和异步静态 SPA；手机布局无横向溢出。截图复核时发现通用冲突错误混入最后所有者提示，已改为通用版本/权限文案，中英同步。

## 契约与授权

`sourceCreateSchema` 的两个类型分支新增可选 `distribution`，类型为已有 distributionPolicySchema。省略时不补入默认字段，以保留旧请求的规范化正文及幂等语义；数据库沿用关闭、5 个 IP、6 小时默认值。没有新增迁移。

提供该字段需要 sources:policy，包括 enabled=false；省略不增加此 scope 要求。既有 sources:write/allow_create、非私有 sources:share 与分组批准继续执行。创建事务写入初始策略后才进行账户关联合并，保留严格 enabled/min 上限/max 窗口与既有 IP 并集。Key 仍须覆盖全部受影响的已有本地来源；准备后 scope 撤销会使来源、策略、任务、来源回执一起回滚。跨所有者关联只共享有效预算，不授予对方来源访问。

主要代码：`packages/contracts/src/{sources,distribution-policy}.ts`，`apps/worker/src/{services/sources,repositories/sources,repositories/source-sync}.ts`，`apps/web/src/features/source-library/{create,create-model,url-field,editor}.tsx/ts` 和统一表单 hook。OpenAPI 的 createSource 描述及产品 skill/工作流已同步；新字段没有被声明为周期刷新能力。

## 验证证据

- `pnpm check`、`pnpm build` 通过，日志 `/tmp/palsproxy-source-create-final-{check,build}.log`。
- `pnpm test` **233 项通过，零失败、零跳过**；日志 `/tmp/palsproxy-source-create-final-tests.log`。新增 6 项策略测试覆盖手动/保存待同步 URL、非法字段不落库、重复账户严格合并并保留历史、跨所有者隐私、Key 条件 scope/并发同键回放/异正文冲突，以及准备后撤销 scope 的整体回滚。
- 5 项隔离真实浏览器通过：新增创建恢复、上游恢复、已有同步流程、逐节点维护和自建来源跳转。日志 `/tmp/palsproxy-source-create-browser.log`。通用冲突文案/保留草稿错误清理修正后，相关上游浏览器单项再次通过，日志 `/tmp/palsproxy-source-upstream-final-browser.log`。
- 新增浏览器采用真实 Worker/D1 与受控合成上游，中文 1440×1000、英文 390×844；验证类型切换保留但不泄漏隐藏草稿、非法端口/策略/负成本、折叠错误展开、取消零写入、真实已提交但丢响应的同键重试、一个资源/快照、零 IP 预占。上游覆盖空白、非法 HTTP、失败保留旧链接、外部并发修改、冲突不发抓取、显式核对后保存及重新打开空白不回显；无 pageerror 或页面宽度溢出。
- 已查看截图 `/Users/revol/Documents/Codex/2026-10-29/wo/source-create-recovery-{zh-CN,en}.png` 与 `source-upstream-recovery-{zh-CN,en}.png`；上游截图已在提示修正后更新复核。

未修改人工预览数据，无新增 Go 变更、提交、推送或部署。下一步按对齐计划的 D09 表继续导入格式、白名单请求头及真实周期调度；长期后台委托须先明确权限与撤销语义，不能保存会话来伪装定时任务。
