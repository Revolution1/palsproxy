# Cloudflare来源抓取容器隔离实验

2026-11-13。用户单独明确批准一次实验：最多1个lite容器、20次合成抓取、主动运行不超过10分钟，结束停止/删除；不接真实私人订阅，不作为默认或长期服务，不代表接受新的Paid默认目标。方案见[ADR0017草案](../decisions/0017-cloudflare-native-source-fetching.md)，默认D1/Free、源站SSRF/TLS/头/大小/恢复要求不变。

当前差距：Worker来源仍依赖已判定失效的外置抓取前提。先核对Cloudflare内部候选是否能保留原Go标准HTTP/TLS的固定IP及完整公网HTTPS覆盖；本实验只回答运行时和资源可行性，不为PG来源repository、产品调度或Free兼容背书。

预检：Docker OrbStack29.8.2可用；现账号容器应用列表为空（仅只读核对）。使用现有Wrangler4.155.0及平台原生Durable Object Container API，不新增npm SDK。官方Go下载索引核对最新稳定go1.27.4；官方golang:1.27.4-bookworm镜像索引摘要sha256:4fa7c968ba93f1635670522dbb01a2c78150443e1385746924566079f36570ea，linux/amd64可用。临时构建上下文仅复制现有internal/fetcher/publicnet代码并记录原文SHA；独立入口仅提供内部health/metrics及原handler，20次进程限额、7分钟独立退出看门狗，DO再限制绝对期限，非公开通用抓取服务。无项目长期运行时代码/依赖改动。

## 本轮结果与清理

本轮授权已使用，未进行第二次云端实验。实际采用Wrangler4.161.0及原生Container API，独立实验模块使用Go1.27.4、x/net0.62.0；镜像固定摘要sha256:645353d91fcbb5b023ff3b91dda1b0b80f17ed5850e3ddac44df5cd33debda63。只有合成数据，未接真实订阅、未部署正式站点。

云端已执行11个抓取任务：10通过、1失败，剩余2个未执行。Cloudflare前置HTTPS、同源重定向保留合成凭据、跨源再返回永久去除敏感头、私网字面量/localhost拒绝、重定向私网/循环限制、原文/解压大小与非法UTF-8均符合预期。localhost在URL检查阶段即拒绝，不能冒充真实DNS重绑定云端证明。响应头超时任务约8063ms返回source_fetch_failed，而预期source_fetch_timeout，因此整轮失败；无效TLS、非法请求头、云端幂等重放及最终进程指标未走到。证据：/tmp/palsproxy-source-container-acceptance.log及私有results.json。

根因是Go的8秒ResponseHeaderTimeout先于12秒总context触发，原实现仅检查context.Err()，遗漏独立net.Error超时。产品fetcher现统一识别context.DeadlineExceeded和net.Error.Timeout()，覆盖解析、连接/响应头与读取正文。实际TLS响应头超时且父context仍有效、DNS超时及正文超时专项通过，Go1.27.4全包测试通过（/tmp/palsproxy-source-fetcher-{timeout-tests,agent-full}.log）。TLS证书校验、固定IP及SSRF限制未放宽。

warm意图13:30:48.596Z至清理完成13:31:23.061Z，共34.465秒，仅为墙钟边界，不是实际CPU/内存/egress/账单测量。因失败提前退出，云端进程指标缺失；本地镜像烟测的RSS不可代替云端指标。不能据此接受长期容器架构，也不能声明Free可用。

finally确认停止，删除容器应用、两个Worker及镜像，独立复核应用/Worker均404、namespace数量0、镜像tag和digest均404且认证registry根端点200、临时凭据文件0。最终日志/tmp/palsproxy-source-container-cleanup-verified-final.log。实例列表可能滞后，即使抓取实际运行时也返回空，故未用列表为空单独证明无实例。资源精确身份保留在忽略的work/source-container-test/resources.json，没有扩大删除范围。

部署过程曾遇到Worker上传后CLI后续查询10007、Docker凭据登录500及registry传输EOF；按已有资源身份用官方API完成路由/所有权核对，官方crane0.22.1资产SHA验证后推送同一镜像，GODEBUG=http2client=0为有效传输配置，没有关闭TLS。不能把这些现象全部断言为同一平台根因。

## 修复后复验准备

修复镜像仅本地构建通过，tag为palsproxy-test-source-container:timeout-fix-20261113，索引摘要sha256:e05e177cd4c2440f311c3b6e2ffb8ee2f4b325f3ddd18aaed368920596447d60。私有retest目录保留源文件SHA、计划和测试入口；慢超时用例移至最后，失败路径也尝试保存指标，localhost命名修正。入口在读取云端凭据/调用API前检查独立授权开关，当前关闭，拒绝执行已验证。尚未推送或创建云端资源。

下一次仍限定1个lite、最多20次合成抓取、主动不超过10分钟并清理，需用户额外批准；原授权明确仅一次，不能自动扩为持续实验。即使复验成功，默认Free来源抓取方案和产品生命周期仍是独立缺口。

## 本地收尾验证

最后pnpm check、pnpm build通过（/tmp/palsproxy-source-experiment-{check,build}-final.log），12份相关导航/记录的本地链接无缺失。依赖告知按固定源重新生成，licenses:check逐项核对327个版本、521份原文一致，但仍因原有两个sharp完整告知缺口返回1（/tmp/palsproxy-source-experiment-license-check-final.log）；未将它报告成全通过。普通执行环境读取pnpm索引曾失败，具备该本机索引读取权限后生成/核对完成，没有通过重装或改版本规避。
