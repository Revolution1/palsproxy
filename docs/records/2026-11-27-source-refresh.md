# 来源刷新与桌面页面复验

2026-11-27。本次修改和截图在本地完成，正式站仍运行手动试用版。

## 从失败到可用

正式站只读记录显示，截图中的来源于北京时间 11:31:03 保存并立即抓取，11:31:04 以 `source_http_error` 结束。11:31:13 的手动重试没有发出上游请求，进入同一来源的 60 分钟间隔。旧界面在排队期间隐藏上次错误并禁用重试。记录仅含任务状态与时间；验证使用独立测试身份、合成 URL 和本地受控上游。

| 桌面浏览器中的操作 | 验证结果 |
| --- | --- |
| 保存健康的订阅链接 | 保存后立即抓取。在当前页面显示导入节点，「用于订阅」随即启用。 |
| 上游先返回 503，恢复后立即点重试 | 上游请求次数从 1 增至 2，节点从 0 增至 1，页面自动更新。旧版在同一步返回 HTTP 200，但上游请求仍只有 1 次。 |
| 对刚成功的来源立即再刷新 | 再次实际抓取并更新同步结果。 |
| 对旧版本已经排队的任务点刷新 | 同一任务完成一次真实抓取。有效租约上的重复刷新返回 HTTP 202，页面继续跟踪该任务。 |

定时刷新继续遵守站点最短间隔，手动操作保留来源权限、在途任务互斥与抓取预算。上游 401/403 提示检查链接、凭据和请求头，429 提示稍后重试。修改解析格式或请求头后立即尝试新设置，单改周期只保存计划。D1、PostgreSQL 原生查询与 Supabase 使用的 SQL RPC 在本地验证。正式站 D1 无需新增迁移。

## 桌面截图

以下均为 1440 × 1000 浏览器原图。对照使用相同视口和测试数据。

| 场景 | 改前 | 改后 |
| --- | --- | --- |
| 添加订阅来源 | [默认弹窗](assets/2026-11-27-source-refresh/before-default.png) | [默认弹窗](assets/2026-11-27-source-refresh/after-default.png) |
| 展开分发 IP 策略 | [展开策略](assets/2026-11-27-source-refresh/before-policy.png) | [展开策略](assets/2026-11-27-source-refresh/after-policy.png) |
| 同时展开高级同步设置和策略 | [展开两项](assets/2026-11-27-source-refresh/before-advanced.png) | [展开两项](assets/2026-11-27-source-refresh/after-advanced.png) |
| 上游临时失败 | [首次失败](assets/2026-11-27-source-refresh/before-initial.png) | [首次失败](assets/2026-11-27-source-refresh/after-initial.png) |
| 上游恢复后点重试 | [仍在等待](assets/2026-11-27-source-refresh/before-detail.png) | [1 个节点可用](assets/2026-11-27-source-refresh/after-detail.png) |

创建弹窗的名称输入框和类型选择器原来受两套高度规则控制。现在两个控件在同排均为 36px，手机端均为 44px。分享设置、三个可展开的可选项、保存按钮各有明确的视觉位置。详情标题与状态同排，常用操作紧邻同步结果，页签和摘要字段使用带文字的 Lucide 图标。页签下方至摘要卡的空隙由 44px 调整到 14px，首屏摘要卡上移 138px。

## 本地验收

集中回归 970 项中 966 项直接通过。修正一处英文单数词条的数量占位符后，双语校验通过。原本缺少执行路径的三个用例使用本机 Chrome、Mihomo、sing-box 单独通过。另已在中英文浏览器验证详情重试、保存导入设置和创建订阅时内嵌添加来源。最终类型检查、下载 skill 导出和前端构建均通过。

## 正式站反馈的来源为何同步失败

2026-11-27 按用户反馈只读核对一个私有订阅来源。以下为北京时间。

| 实际时间 | 已保存的结果 |
| --- | --- |
| 11:31:03 至 11:31:04 | 抓取任务执行，返回 `source_http_error`。 |
| 12:34:05 至 12:34:07 | 第二次执行，返回同一错误。没有成功快照，节点数为 0。 |
| 13:07:12 | 又创建了一项任务，查询时尚未开始执行。 |

正式版本在上游返回非成功 HTTP 响应后即结束抓取，随后才会进行的格式识别和节点解析均未执行。该来源使用自动识别和默认请求头。历史记录只留了通用错误，不能还原某个具体 HTTP 状态，或据此判断链接是否过期。排查没有读取上游链接、节点凭据或响应正文。

添加来源、创建订阅时内嵌添加来源、替换链接，共用可直接核对完整地址的 URL 输入框。替换时只显示本次新输入，已保存链接仍由服务端加密保管。

本地版现在将上游响应的三位数字保存为来源最近错误与同步任务的诊断码，例如 `source_http_404`。来源概览、更新记录与任务详情显示具体 HTTP 状态及相应操作提示。对既有通用错误仍显示原有解释，超时与尚未收到响应的网络错误仍单独显示。复用现有 D1 / SQL RPC 失败写入，数据库无新增字段。

在绑定回环地址的独立本地 Worker 上，从浏览器通过正常账号保存两份无令牌的公开测试来源。一份实际请求成功并导入 1 个示例节点；另一份上游实际返回 404，D1 任务为 failed，页面显示 HTTP 404。正式站历史没有这个数字。这两项本地结果用于验证调试入口和错误显示。

用户随后提供原链接。使用原链接、本机隔离 Worker 和默认请求头保存为私有、仅手动刷新的来源，本次返回 HTTP 403，节点数为 0。以相同 Workers 抓取方式核对响应，服务端标识为 Cloudflare，正文类型为 HTML，包含 Cloudflare 安全拦截页标题和明确的拒绝访问提示。没有收到节点配置。具体命中的防护规则需由上游查看；正式站两次过往请求仅能确认非成功 HTTP 响应。此记录只保留固定诊断字段，省略私有链接、令牌、响应正文和节点凭据。

更改后的项目集中回归 970 项全部通过，另已定向验证上游 HTTP 状态回写与双语页面提示。

### 与 Clash Verge 的同链接对照

两边保存的主机、路径和全部查询参数一致。13:39:01 本地 PalsProxy 收到 403。13:50:41 本机 Clash Verge Rev 2.5.10 的刷新日志、订阅更新时间和配置文件写入时间一致，保存了 28 个节点和 14 个策略组。两次请求来自不同客户端，现有记录无法确定触发上游防护的具体条件。

将 Clash Verge 刚保存的节点逐个交给 PalsProxy 的导入器离线解析，28 个 VLESS + XHTTP 节点均返回 `source_unsupported_node`。逐项核对发现，28 个都启用了跳过节点证书校验、在普通 TLS 中指定客户端指纹，并使用缺少起始 `/` 的 XHTTP 路径。另有 3 个使用动态 ECH 查询。当前导入器或节点模型拒绝这些设置。此项复现使用本机已有配置，未修改来源或节点设置。抓取层的 403 和导入层的参数兼容性需要分别验收。

### 下载请求对照与导入修复（本地）

11 月 27 日 14:10:11（北京时间），本地 Worker 使用默认身份再次正常抓取，收到带 Cloudflare 拦截说明的 HTTP 403。响应没有明确的规则编号，也没有标记为交互式质询。14:19:55，Clash Verge 的同一条来源刷新成功。正式 D1 的第三次任务在 13:34:05 至 13:34:07 执行失败，三次均只留下通用 HTTP 错误码。正式实例的出口地区及当次数字状态码无记录。

对已安装的 Clash Verge Rev 2.5.10 与 PalsProxy 的实际 SourceFetcher 做了一次同接收端对照。两者分别向无凭据的本机 HTTP 接收端发请求。Clash Verge 经应用原生订阅入口调用与刷新共用的下载函数，接收端返回 410，测试前后的 profile 列表与选中项一致。[Clash Verge 下载函数](https://github.com/clash-verge-rev/clash-verge-rev/blob/v2.5.10/src-tauri/src/config/prfitem.rs#L249-L297) · [请求构造](https://github.com/clash-verge-rev/clash-verge-rev/blob/v2.5.10/src-tauri/src/utils/network.rs#L158-L265)

| 本机 HTTP 接收端观测 | Clash Verge | PalsProxy 本地 Worker |
| --- | --- | --- |
| 方法与身份 | GET，自身应用与版本 | GET，自身应用与版本 |
| Accept | 接受任意类型 | YAML、纯文本、JSON |
| 压缩声明 | gzip | 此次未发送 |
| Worker 来源标记 | 无 | 有 |
| Cookie、Authorization、Referer、条件请求头 | 均无 | 均无 |

随后两个真实客户端分别访问同一上游域名的公开地区诊断页，全程未使用订阅令牌。Mihomo 的实时日志记录了两次请求选择相同的策略及线路，Cloudflare 对本地 Worker 返回日本（JP）。上游公开教程要求从中国大陆网络刷新，并在路由器教程中要求保留客户端默认的订阅 User-Agent。[iOS 更新说明](https://besnow.org/ios) · [路由器订阅说明](https://besnow.org/openwrt)

此结果说明 Worker 的当前访问条件与公开要求不符，也没有支持“两者必然走不同线路”的证据。诊断页与带令牌的订阅路径不同，历史成功请求在上游可见的 IP、具体规则及是否仅由某个头触发仍未知。云端子请求由平台标识，回环 HTTP 的头部观测不能代表线上完整的 HTTPS 链路。[Cloudflare 关于 Worker 请求的说明](https://developers.cloudflare.com/fundamentals/reference/http-headers/#cf-worker)

节点修复后，原缓存的 **28/28** 个节点通过整份配置解析、正式快照加密和解密，连接 ID 互异，全部保留可解析的上游分组标注。完整 Clash 输出保留 28 个节点的 TLS 选项和规范化路径，3 个节点保留 ECH 查询域名。完整配置通过 Mihomo 1.19.33 的离线校验。预览隐藏真实地址与凭据。选 sing-box 时按 XHTTP 筛除，选 Surge 时按 VLESS 筛除；混合来源仍可下载其余兼容节点。浏览器验证了 403 后即时重试及合成上游恢复后的成功导入。这些结果没有验证真实上游下载已恢复，也没有测试节点连通性。

本批类型检查及前端构建通过。集中回归 974 项全部通过，零跳过；另经本机 Chrome 验证既有来源详情仍可打开并显示 HTTP 403。

### 403 复核与 XBoard 通用格式

15:21:49，本地 Worker 使用 PalsProxy 身份，在请求中声明可接收标准错误详情，收到 HTTP 403 和 Cloudflare 的 HTML 拦截页。15:25:10 按产品默认请求头再次核对，仍是同一类页面。后一次响应未提供 `cf-error-type`、`cf-error-origin`、明确的 1xxx 错误号或质询标记。由此可定位到订阅正文返回前的拦截，公开响应未指明触发条件。[Cloudflare 错误响应头](https://developers.cloudflare.com/support/troubleshooting/http-status-codes/cloudflare-error-headers/)

Clash Verge 的链接修正只处理没有查询串、把参数分隔符放进路径的链接，本次链接不满足该条件。参考 XBoard 源码在无法匹配客户端时会选择 General，正常返回包含节点 URI 的 Base64 文本。其默认账户不可用分支返回空的纯文本 403。这两种默认行为都不能解释实测的 HTML 拦截页。运营方可自定义服务和边缘策略，公开源码无法确定本站策略。[XBoard 订阅入口](https://github.com/cedar2025/Xboard/blob/e68fec50ef48d86f7666c5ff5e758f2a6e9fa313/app/Http/Controllers/V1/Client/ClientController.php#L35-L95) · [General 输出](https://github.com/cedar2025/Xboard/blob/e68fec50ef48d86f7666c5ff5e758f2a6e9fa313/app/Protocols/General.php#L22-L55)

按 General 的 VLESS 导出代码构造测试来源，复现了此前只在 Clash YAML 中修复的部分兼容问题。URI 导入现可保留普通 TLS 节点显式提供的证书校验选项，并按客户端语义补齐 XHTTP 路径开头的斜杠。XBoard 导出 TCP 等节点时也会附上 `mode=multi`，这些传输用不到这个字段，导入时可忽略它。对于 gRPC 和 XHTTP，该字段会改变传输行为，导入器仍按支持的模式校验。修改只影响节点配置解析，上游订阅 HTTPS 下载继续使用正常的证书验证。[XBoard VLESS 导出](https://github.com/cedar2025/Xboard/blob/e68fec50ef48d86f7666c5ff5e758f2a6e9fa313/app/Protocols/General.php#L155-L243)

15:32，本地 workerd 与 D1 使用合成的 XBoard General 来源验证普通用户流程。添加来源返回 201，自动发出一次上游 GET 后状态从 queued 变为 succeeded。D1 的活动快照已加密并含两个节点，来源用量保留了上传、下载、总额和到期时间。创建订阅后，默认 Clash 链接匿名下载返回 200，所得 YAML 保留了 XHTTP 节点的路径、模式及显式 TLS 设置，也保留了 TCP 节点的默认证书校验。对应配置通过 Mihomo 离线校验，订阅模块的 156 项测试通过。随后本批类型检查、前端构建及 975 项完整回归均通过，零跳过。
