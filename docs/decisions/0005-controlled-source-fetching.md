# ADR 0005：由 Go Agent 的独立抓取模式获取第三方订阅

**2026-11-13更新：用户要求简化，现转向Workers原生fetch，取消外置抓取器/容器及应用层DNS固定IP前提。下文为旧实现记录，更强的旧防护要求不再作为新方案硬门槛，以[统一约束](../project-constraints.md)为准。**

**2026-11-11：外置抓取进程作为产品部署前提的选择已被[Cloudflare原生约束](../project-constraints.md)替代，待实现迁移。** 下文保留现有实现、安全依据与测试事实，不再推荐新增长期服务器。替代方案必须保持SSRF、DNS重绑定、重定向、TLS及敏感头等防护，不能为消除依赖直接退回未经验证的fetch。原平台限制需选型时重新核对。

状态：本地已实现，2026-10-30。面板仍为 Workers + D1 + 静态 SPA；此决策增加一个受信任的抓取进程，尚未部署。

## 约束与选择

来源 URL 是用户输入，不能允许它访问内网、环回、云元数据或通过重定向绕过检查。仅先查询 DNS 再执行普通 fetch 会产生二次解析的时间差，不能保证实际连接的是已检查地址。

Workers 的 [resolveOverride](https://developers.cloudflare.com/workers/runtime-apis/request/) 受同 zone 限制，不能泛用到任意第三方域名；[node:https](https://developers.cloudflare.com/workers/runtime-apis/nodejs/https/) 包装 fetch，并不提供普通 Node 的完整 Agent/TLS 选项。[TCP sockets](https://developers.cloudflare.com/workers/runtime-apis/tcp-sockets/) 还限制 Cloudflare IP，不能作为通用订阅抓取方案。

使用 Go 标准库 net/http：先验证全部 DNS 结果，再将已检查 IP 固定到 DialContext；Host、SNI 和证书校验仍使用原域名。每次重定向都重复检查，禁用环境代理，不把浏览器/API 请求头转交上游。不自己实现 HTTP/TLS 协议解析。2026-11-03 的白名单扩展仅允许单独保存的上游头，规则见下文。

## 部署边界

Worker 只调用部署者配置的 SOURCE_FETCHER_URL，使用 SOURCE_FETCHER_TOKEN 鉴权；不接受用户选择抓取服务地址。Agent `fetcher` 模式默认只监听 127.0.0.1:9790，远程使用需由受信任的 HTTPS 入口保护并妥善配置日志。该进程可与自建节点 Agent 同机，但独立模式本身不表示代理内核已实现。

因此 URL 导入目前不是纯 Workers 单进程功能；需要一个可达的抓取服务。没有抓取服务时明确返回未配置，不退回无保护的 Worker fetch；手动来源仍可使用。用户链接会经过自有抓取服务，只应部署在信任的主机，不转发给公共订阅转换服务。

## 已实现边界

- HTTPS 域名；拒绝 URL 用户信息、片段、IP 字面量、非公网 DNS 结果；重定向最多 3 次。
- 整条抓取最长 12 秒；Go 同时最多 4 个请求。请求体 16 KiB（容纳 URL 与白名单头的 JSON 转义）、响应头 32 KiB、压缩前后正文各 1 MiB；Worker 解析器另外限制 256 KiB 和 100 个节点。
- 默认校验证书，禁止环境代理和继承浏览器 Cookie/API 鉴权。显式 upstream_headers 仅允许 User-Agent/Accept/Authorization，双层校验规范名称、非空 ASCII 和 256/512/2048 长度；不允许 Host、Cookie、转发头或 Accept-Encoding。值加密不回显，Go 不保存。上游错误只返回固定错误码。
- 同源重定向保留显式头，跨源永久移除（含后续返回原站）；所有跳转继续重复目标/DNS/TLS 校验。更换上游 origin 时，Worker 要求明确清空或重填旧自定义头，成功后才原子保存 URL/头/节点。头凭证按 origin 参与 HMAC 名额关联，清空不删历史。
- Worker 的 fetch 使用独立调用和 manual 重定向模式；对抓取服务重定向直接失败，不带密钥跟随。GitHub 适配器使用相同原则。
- 当前 URL 创建为先保存后持久任务导入，具有有限租约恢复和执行/提交授权检查；手动刷新复用任务。无周期刷新调度。服务并发限额和成员 API 预算限制负载，并发任务只允许当前来源/任务版本提交；修改导入设置、生命周期或授权后旧结果不能覆盖。

测试包含 DNS 重绑定、混合公网/内网答案、重定向、TLS、压缩大小、超时、鉴权、并发，以及真实 workerd → Go HTTP 服务 → TLS 测试上游的链路。测试注入的解析器、证书信任和本地拨号只存在于测试文件，生产没有跳过网络或证书校验的开关。
