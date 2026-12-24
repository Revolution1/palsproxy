# PalsProxy Agent

原创代码采用 [MIT 许可证](../../LICENSE)。标准可执行文件包含 GPL 组件，整体按 [GPL-3.0-or-later](COPYING) 分发。详见[许可说明](../../NOTICE.md)。

部署边界见[项目目标与约束](../../docs/project-constraints.md)：managed等节点数据面职责保留；issuer/fetcher/probe-serve服务命令已退出产品入口，内部历史测试代码不作为部署组件。源码包与独立编译步骤见 [SOURCE.md](SOURCE.md)。

Agent 负责自建节点运行、成员身份同步、用量补报及健康观测。协议、传输和客户端支持范围以[客户端兼容矩阵](../../docs/client-compatibility.md)为准；来源导入/输出支持不自动代表自建运行支持。Naive 的 HTTP1/H2/H3、可选 UDP-over-TCP 已接通，Mieru 支持 TCP/UDP 载体及端口范围，其他协议的具体限制见矩阵。

当前命令包括 version、enroll、control、managed、check-certificate、prepare-certificate-request、issuer-account 和 backup-usage。managed 已接 Trojan/VMess/VLESS 的已验证 TLS 组合、普通与 SS2022 AES Shadowsocks、HTTP、SOCKS5、AnyTLS、Hysteria两代、TUIC、Mieru及Naive，以及按成员凭证、配置同步、用量耐久队列、在线/证书观测与系统资源上报。各协议传输和客户端验收范围见 [兼容矩阵](../../docs/client-compatibility.md)。control 提供独立心跳诊断。依赖来源见 [third_party](third_party/README.md)。

本页只说明节点端程序。安装 PalsProxy 面板请看[自托管入口](../../docs/self-hosting.md#选择安装方式)。站点自动补丁和节点自动更新需要分别配置。

Linux 一键安装由 systemd 启动单个 `managed --auto-update --config <绝对路径>` 进程。Agent 随心跳取得[逐台升级许可](../../docs/self-hosting.md#agent-自动更新与回退)，下载并预检候选程序，试运行通过后确认安装。`managed --check --config <绝对路径>` 可在不占用监听端口和用量队列的情况下检查配置和面板访问。默认的 `managed` 命令不会自动更新。自定义 systemd 服务要启用自动更新，需按[单进程迁移步骤](../../docs/playbooks/agent-and-clients.md#切换到单进程-agent)准备程序目录和看门狗。

`managed` 随心跳发送[最近运行摘要](../../docs/agent-usage.md#查看-agent-日志)，[详细日志](../../docs/agent-usage.md#查询本地详细日志)保存在本机 `diagnostics.sqlite`。自 rc.5 起，Agent 可主动向配对站点建立 WebSocket 接收查询，再通过 HTTPS 返回一页脱敏结果。无需开放入站端口。实时连接中断时可等心跳派发查询，代理继续工作。


TCP Brutal启动前会通过短期loopback TCP socket检查实际内核选项，缺模块时不ACK为运行成功。无模块Linux三协议拒绝/恢复及普通复用18组合已有实际执行证据；正向tcp-brutal仍待支持该模块的Linux环境。测试缺模块路径时需显式设置PALSPROXY_TEST_EXPECT_NO_BRUTAL=1，再运行TestMultiplexBrutalMissingKernelNeverAcknowledges；测试不安装/加载模块。详细边界见docs/client-compatibility.md。

## 构建与平台验证

从本目录执行以下命令（Go 1.27+）。产物路径位于仓库之外；构建不会配对、安装服务或部署服务器。

```sh
GOOS=linux GOARCH=amd64 CGO_ENABLED=0 go build -trimpath -o /tmp/palsproxy-agent-linux-amd64 ./cmd/palsproxy-agent
GOOS=linux GOARCH=arm64 CGO_ENABLED=0 go build -trimpath -o /tmp/palsproxy-agent-linux-arm64 ./cmd/palsproxy-agent
GOOS=darwin GOARCH=arm64 CGO_ENABLED=0 go build -trimpath -o /tmp/palsproxy-agent-darwin-arm64 ./cmd/palsproxy-agent
```

当前源码三平台构建已通过，Linux产物为静态ELF，macOS为ARM64 Mach-O。交叉构建不证明Linux实际运行、端口/防火墙或公网证书正确；本地运行与完整协议证据见兼容矩阵。对外分发还必须包含原始依赖告知及保留/修改源码，并完成现有许可证门槛，不能只发送单个二进制当作完整发布。运行前用 `palsproxy-agent version` 确认命令入口。

## 配对与身份保存

通过私密环境提供 PALSPROXY_PANEL_ORIGIN 和 PALSPROXY_ENROLLMENT_TOKEN，然后运行 `palsproxy-agent enroll --identity-dir /private/path/identity`。父目录必须已存在；命令创建 0700 身份目录和 0600 identity.json，先同步保存随机机器凭证，再调用配对 API。所有者可通过 POST /api/v1/machines 创建服务器，再 POST /api/v1/machines/{id}/enrollment 签发令牌（JSON {}、当前 If-Match 和 Idempotency-Key）；使用 API Key 时，签发要求 machines:enroll 和对应服务器授权。真实管理页面提供服务器创建和配对入口。

响应丢失可在配对令牌有效期内以相同目录重试，不要删除身份文件或生成新凭证。身份绑定面板地址，不能用于另一实例；文件包含秘密，不要提交或分享。成功后移除配对令牌环境变量，以相同面板地址运行 `palsproxy-agent control --identity-dir /private/path/identity`。control 只读身份文件，缺失时停止；不会隐式重新注册。配对与 control 的本地回环测试均需显式 `--allow-local-http`。

## 心跳与用量

内部 managed 同步循环现在会把运行节点样本写入 usagequeue，并为配置切换、停止尾部、采样失败和队列满记录持久缺口摘要。摘要仅表示覆盖不完整，不估算缺失字节；HTTP 用量发送/接收已接通；managed.Run 通过独立发送循环排空持久队列，临时故障退避，永久拒绝停止节点并保留批次。该循环由 managed 命令启动；control 保留为只发送心跳的诊断命令。

internal/usagequeue 已提供身份绑定的本地待确认批次存储，达到容量上限时显式报错，收到精确批次确认后才删除。已验证进程非正常退出后的已提交数据恢复；已接入 managed 采样及 HTTP 上报，由 managed 命令启用，control 不发送用量。

内核适配层已能采集成员累计上传/下载、活跃去重 IP 数及计数 epoch。累计字节已接入 managed 持久补报，在线快照通过 SendPresence 上报。面板提供累计/区间流量、在线成员和历史查询；活跃 IP 数与设备数量分别解释，失联或过期样本显示观测状态。

`palsproxy-agent control` 从私密环境读取 PALSPROXY_PANEL_ORIGIN；使用上述身份目录，或通过 PALSPROXY_MACHINE_TOKEN 提供独立 pm_ 机器凭证，两种方式不可同时指定。不接受成员 API Key。

远程面板必须 HTTPS；本地测试需显式添加 `--allow-local-http`，且地址必须是字面量回环 IP。每 30 秒上报 not_configured，版本为 0；它不启动代理内核。临时网络错误、429/5xx 使用原报告退避重试（60 秒至 5 分钟），401 等永久错误停止。SIGINT/SIGTERM 可中断请求与等待。不在参数或日志中放机器令牌。

## 来源抓取

由Workers原生fetch完成，Agent不提供fetcher服务命令。

## 本地测试

```sh
go test -race ./...
# 先在仓库根目录 pnpm install，再从 apps/agent 运行：
PALSPROXY_TEST_WORKER=1 go test -race -count=1 ./...
```

第二条会构建真实 Worker、启动隔离 D1、临时 Go HTTP 服务及 TLS 上游，测试导入、刷新、幂等、私有来源权限、重定向拒绝及失败保留旧快照，并单独验证加密头的使用/替换/清空和换 origin 的明确处理。测试夹具使用虚构节点，不产生代理流量，不使用共享预览数据库。默认 Go 测试会跳过这两项跨语言测试。
## 外部证书本地检查

内部 CertificateStore 已提供别名到本地文件的映射：目录须为私有目录，文件路径相对该目录，私钥不得被组或其他用户读取。使用 os.Root 限制读取范围；允许目录内的相对符号链接用于证书轮换，拒绝绝对链接或目录外目标。每次解析重新验证证书链、有效期、名称和私钥匹配。managed 模式通过配置文件中的 certificates 映射加载这些别名，control 模式用于心跳诊断。

运行 `go run ./cmd/palsproxy-agent check-certificate --cert /path/fullchain.pem --key /path/privkey.pem --server-name node.example.com`，检查证书链、域名、有效期、服务端用途与私钥匹配。默认使用系统信任根；隔离测试的私有 CA 可通过 `--ca /path/ca.pem` 显式指定。文件允许证书管理器使用的符号链接，限制输入大小，不输出私钥或 PEM 内容。

此命令仅本地检查，不上传证书、不启动代理，也不代表 DNS 或公网连通性已验证。代理内核配置和生命周期已由 managed 模式接入。


## 托管运行（多协议）

先使用 enroll 建立本地身份，将返回的机器 ID 填入 [examples/managed.json](examples/managed.json) 的副本。配置中三个目录都使用绝对路径；identity_dir 使用配对时的目录，usage_dir 和 certificate_dir 需由操作者预先创建为 0700。配置副本和私钥使用 0600。示例机器 ID 必须替换，仓库示例不能原样启动。不要把真实 identity.json、私钥或机器凭证加入 Git。

通过环境设置 PALSPROXY_PANEL_ORIGIN 为配对时的同一个面板地址，然后运行：

```sh
palsproxy-agent managed --config /private/path/managed.json
```

默认节省模式：配置/心跳/在线状态约60秒，证书任务约300秒轮询，用量发送队列清空后约300秒再检查。首次批次尽快发送，积压串行发送并保留退避。reporting可显式覆盖三个秒数字段；sync_seconds限制30–60秒，避免超过90秒新鲜度，certificate_poll_seconds为30–300秒，usage_flush_seconds为30–900秒。更快频率会使Free容量估算失效。

采样仍在本地事务中持久保存；未发送、同节点/epoch/revision/成员且累计计数被新值完整覆盖的快照可合并。发送前取消可替换标记，未知结果保留原ID跨重启重试；不跨权限/epoch边界，不用内存丢弃计量。较低发送频率使流量曲线更稀疏，累计字节仍完整。SIGTERM尾量保留在队列，不承诺退出前已送达面板。

本地字面量回环 HTTP 需显式添加 --allow-local-http。managed 只使用已配对身份目录，不接受 PALSPROXY_MACHINE_TOKEN 环境凭证。机器 ID 与面板配置不一致时，在打开用量队列之前拒绝；队列绑定面板地址与机器 ID，防止误用其他机器历史数据。进程收到 SIGINT/SIGTERM 会停止监听、保存尾部样本并关闭队列；未确认样本留待下次启动补报。

certificates 中的别名应与节点配置 certificate_ref 一致。文件路径必须相对 certificate_dir；私有测试 CA 可显式增加 ca 字段，公网证书默认使用系统根。私钥不会上传面板。每轮配置同步会重新读取证书，轮换会重启节点组并记录采样边界。节点由面板配置声明协议及所需证书；HTTP/SOCKS的TLS可选，SS和Mieru不需要TLS证书。Reality使用独立密钥配置。control 仍只是心跳诊断，不启动这些节点。

本地命令测试覆盖身份不匹配拒绝、空节点配置运行、退出与再启动；真实非空节点由 managed 内部集成测试覆盖。完整 CLI + Worker + 实际代理流量联调已通过 integration/managed-agent.ts，覆盖两位成员用量和凭证撤销停机；节点创建、更新、归档以及来源共享已接入公开 API 与页面。

### 断网、重启与补报边界

运行中配置或心跳遇到网络故障、HTTP 429 或 5xx 时，Agent 继续运行已应用的配置，保存采样并退避重试。断联期间新增、暂停及撤权无法即时同步。收到明确的认证拒绝（401/403）仍停止监听。启动前的身份/机器配置校验若不可用，当前 CLI 会退出，不读取缓存配置继续提供代理；面板恢复后需要进程重新启动。不要通过删除 usage_dir、重建身份或更换面板地址来“修复”暂时断网，这会破坏未确认批次的恢复条件。

`integration/managed-agent.ts` 通过回环故障网关验证：Worker 提交用量后丢失回执、运行中离线停监听、SIGKILL 后保留本地队列、离线启动拒绝、恢复启动使用最新分享权限、原批次逐字重放并去重。仅证明已持久采样的补报；强制退出前尚未采样的字节不保证保留。当前本地缺口摘要不等于面板已接收缺口，异常退出检测/缺口上传仍待实现。在线观察不进入持久用量队列，历史补报不能延长在线有效期。

## 本地证书请求准备（自动签发基础，非签发入口）

prepare-certificate-request 使用 Go crypto/x509 生成单 DNS 名称的 ECDSA P-256 私钥与签名 CSR。私钥保存在独立的 0700 目录下 certificate-requests.db（0600、bbolt 同步事务），标准输出只有绑定信息、PEM CSR 与 SHA-256。目录不得由不可信进程写入，不要把这个数据库加入 Git、日志或用量备份。这个诊断命令本身不联网；managed 已共用本地库自动处理准备任务，并接收工作流签发结果与受控部署；公网 CA/DNS 与独立签发执行器整链路继续按部署验收执行。它不是普通用户创建节点的额外必经步骤。

命令参数：

- --state-dir：已创建的私有证书请求目录，独立于 usage_dir。
- --panel-origin：HTTPS 面板 origin；与 machine-id 共同绑定本地数据库。
- --machine-id、--node-id：小写规范 UUID；--node-revision：当前节点版本。
- --request-id：稳定的小写规范 UUID，同一意图重试必须复用。
- --server-name：单一 DNS 名称，按 IDNA 转 ASCII 和小写；暂不接受 IP、泛域名或本地单标签名称。现有外部证书路径不受此限制影响。

示例结构（替换各占位值）：

~~~sh
palsproxy-agent prepare-certificate-request \
  --state-dir /private/operator/certificate-requests \
  --panel-origin https://panel.example.com \
  --machine-id 'replace-with-machine-uuid' --node-id 'replace-with-node-uuid' --node-revision 1 \
  --request-id 'replace-with-request-uuid' --server-name node.example.com
~~~

重试和进程重启返回同一 CSR；同 ID 换节点、版本、域名或机器会拒绝。输出失败后也重试原 ID，不丢弃本地状态重建密钥。数据库上限 128 个请求，到限拒绝新增但仍允许已有请求重读，不自动淘汰密钥；部署完成、替代与安全清理生命周期尚待接入。文件损坏或绑定不同面板时拒绝使用，不自动覆盖。

本地 CSR 签名只证明持有私钥，不证明请求者拥有域名。控制面验证当前成员/机器/节点/域名授权、完整 CSR 名称和请求版本，再编排 CA 订单；只有返回证书通过链、名称、密钥及部署验证才可标为已部署。

内部 certrequest.Store.Accept 可接收与原请求绑定的证书链，使用本地私钥、当前操作员信任库、当前时间和精确名称验证后原子保存。重复同链返回同一摘要，不同链不能覆盖；Certificate 重读时再次验证。返回状态始终为 awaiting_deployment，不代表监听已加载。此能力已由机器证书领取接口与 managed 自动循环调用；调用方必须提供当前已授权的节点意图。返回链附带的 CA 证书不会自动加入信任库。

Worker 的 certificate-request 适配器已通过本 CLI 生成的公开样本完成跨语言签名验证。该样本只有 CSR，不含私钥；签名证明密钥持有，不授予域名或成员权限。自动签发入口仍需通过正式资源授权。

控制客户端已提供 CertificateRequests 与 SendCertificateRequest，对应机器专用准备任务拉取与 CSR 提交 API。它们验证机器/节点/请求身份、数量上界、重复任务、严格 JSON 及 ACK 的 request_id/CSR SHA-256；重试应调用本地 Store.Prepare 复用原密钥。当前 managed 已自动轮询这些准备接口；prepare-certificate-request 仍是离线诊断命令。自动准备本身不表示已签发、下载或部署；后续流程由正式证书工作流推进。

### 自动准备任务

managed 在 certificate_dir/requests 自动创建 0700 目录和 0600 请求库，身份/面板验证后才打开。certificate_dir 因此需要可写，且请求目录不得处于 usage_dir 或 identity_dir 内（包括父目录符号链接指向这些目录的情况）。与旧版默认布局兼容，无需用户在面板中额外选择本地路径；不要把请求库放进用量备份。

独立工作循环默认约每 5 分钟拉取一次；仅有任务时重读当前机器配置，匹配节点 ID、版本和 TLS 名称后才准备密钥。每轮网络处理上限 30 秒；失败从 60 秒退避到最多 5 分钟。取消/版本冲突跳过旧任务，下一轮读取新状态；存储失败仍尝试其他已有请求。128 个保留请求上限仍有效，生命周期清理尚未接入。

准备故障不修改有效代理配置；机器身份 401/403 拒绝会结束托管并走原有停机/用量收尾。状态变化输出固定阶段与 submitted/skipped/failed 数量，不输出任务名、CSR、私钥、机器凭证或原始错误。submitted 只代表已收到 CSR 回执。退出等待准备请求取消并关闭私有库。

本地诊断可显式加 --allow-local-http，仅允许 IP 字面量回环地址，默认仍要求 HTTPS。需要读取 managed 的同一请求时，先停止该进程，再使用 certificate_dir/requests 与原请求参数；不得创建新 ID 来掩盖未知提交结果。

真实集成命令：node --test apps/worker/test/integration/certificate-agent.ts（从仓库根运行），使用隔离 Worker、本地 TLS 证书及真实 Go CLI；验证真实CSR自动提交、本地CA签名、领取/实际TLS加载、续期替换、回执丢失恢复及原CSR重读。使用受控签发/DNS边界，不联系外部ACME CA或Cloudflare DNS。

## 受控签发账户命令

`issuer-account` 是部署操作员的账户维护入口，不是普通成员或 managed 节点的安装步骤。账户维护命令本身不会签发或部署节点证书；签发由Workers原生ACME完成。面板 origin 目前仅绑定本地身份，不会通过此命令连接面板。CA默认Let’s Encrypt staging；`--environment production`选择独立正式账户与签发环境，不接受任意目录地址。

所有操作使用同一组 `--state-dir`、`--panel-origin`、`--issuer-id` 和 `--environment`（省略时staging）。目录须预先创建为 0700，独立于用量/节点身份/节点 CSR 库；issuer ID 为稳定小写 UUID，不要每次生成新值。数据库为 issuer-account.db（0600），不要放入 Git、用量备份或上传给成员。

| 操作 | 行为 |
| --- | --- |
| `init` | 本地生成并保存账户密钥，返回公开指纹；同身份重试保留密钥，不联网 |
| `status` | 读取本地公开状态，不创建缺失库、不联网 |
| `terms` | 只读取选定环境当前CA条款URL，不注册、不记录同意 |
| `register --accept-terms-url <url>` | 明确接受当前 URL 后，持久保存单次提交状态再注册；条款改变会拒绝 |
| `recover` | 用原密钥查询既有 CA 账户，恢复原账户 URL；不新建账户、不替换密钥 |

示例结构（先替换路径、域名与固定 UUID）：

~~~sh
issuer_state_dir=/private/operator/palsproxy-issuer
issuer_id=replace-with-stable-lowercase-uuid
panel_origin=https://panel.example.com
install -d -m 0700 "$issuer_state_dir"
palsproxy-agent issuer-account init --state-dir "$issuer_state_dir" --panel-origin "$panel_origin" --issuer-id "$issuer_id"
palsproxy-agent issuer-account status --state-dir "$issuer_state_dir" --panel-origin "$panel_origin" --issuer-id "$issuer_id"
palsproxy-agent issuer-account terms --state-dir "$issuer_state_dir" --panel-origin "$panel_origin" --issuer-id "$issuer_id"
~~~

阅读 terms 返回的条款后，使用同一组参数运行 `register --accept-terms-url '原样填入已接受的 terms_url'`。该命令会真实请求选定CA环境创建账户；本地初始化和查状态不会。网络操作总预算 30 秒，可由 Ctrl-C/SIGTERM 取消。输出为公开 JSON，不包含私钥；参数和底层错误不直接回显。

若注册结果未知或输出失败，保留原目录与 UUID，先 `status`，再 `recover`。submitted 表示外部结果待核对，不表示账户已注册；registered 也不代表节点证书已签发。查不到账户不会允许重复注册或更换密钥，需要继续核对原因；人工重新提交流程尚待实现。已有空文件、损坏库、不同身份或符号链接均拒绝，不通过删除状态解决。

## 证书签发

由Workers原生ACME完成，Agent不提供issuer服务命令。账户维护与节点本地CSR/安装职责保留。

### managed 自动领取已签发证书

在 managed 配置中可选添加 `"issued_certificate_ca": "/absolute/path/staging-roots.pem"`。测试环境使用操作员本地的根证书包，启动时读取；正式环境设置 `"issued_certificate_ca": "system"` 使用系统信任根。修改信任配置后按运维流程重启。省略时只准备 CSR，不领取签发结果。此字段与外部 certificates 别名中的 ca、面板 HTTPS 信任分别处理。

开启后，独立证书循环读取当前可领取任务，核对节点配置并用原私钥验证保存；已保存且仍有效的材料不重复下载。状态 awaiting_deployment 表示本地保存成功，received/cached 只是本轮计数，不能解释为监听器已切换。临时错误退避；机器身份撤销会停止托管。Agent 已可加载由私有运行配置明确选定的原任务证书；控制面已根据接收回执生成部署选择，再以匹配的实际加载上报确认完成。

私有运行配置的 `issued_certificate` 绑定 request_id、csr_sha256 和 fingerprint_sha256。Agent 只从本机原任务库加载并重新验证，拒绝跨节点/版本或不匹配指纹；不接收证书或私钥路径。该字段由控制面部署选择生成，不应手工伪造配置作为正式部署。现有外部 certificates 别名继续可用。

## 节点检查

复用managed本机状态、心跳和在线/证书观测，不提供probe/probe-serve服务命令，也不轮询中央探测任务。

### 首次自动证书等待

已配置签发证书存储与 `issued_certificate_ca` 的 managed Agent，在匹配证书尚不可用时保持控制与证书准备/接收循环，关闭未验证监听并上报 `failed`，不会确认未应用修订。证书受信任且绑定匹配后，通过正常配置轮询加载。此行为不跳过证书校验，也不把认证拒绝或其他配置错误转成无限重试。首次自动签发不要求预先生成自签名证书；尚未启用自动接收时，沿用外部证书配置要求。


### CA账户环境

`issuer-account init|status|terms|register|recover` 支持 `--environment staging|production`，默认 `staging`。production必须使用独立私密目录；既有目录绑定包含CA目录，跨环境加载或初始化被拒绝，不改写已有账户或密钥。仅支持固定的Let’s Encrypt官方目录，不接受任意目录URL。

先对选定环境执行`init`和`terms`；`register`仍要求明确的`--accept-terms-url`，并与该环境当时公布的条款一致。恢复使用原目录、原环境和原身份，不能用重新初始化替代。Worker原生ACME使用独立正式账户与对应信任根。Worker必须显式设置`CERTIFICATE_ISSUER_ENVIRONMENT=production`且配置同环境账户，默认仍为staging。Agent通过`issued_certificate_ca: "system"`显式启用系统信任链接收。代码支持不等于实际正式证书验收已完成。

正式环境迁移0125保留旧staging任务及关联记录，不改写历史环境。切换签发配置不会把旧任务迁移到新账户；恢复旧任务须恢复其原绑定。正式证书验收须使用客户端默认信任，不注入staging根或跳过TLS验证。


### 将已有ACME账户迁移到原生Worker

`issuer-account export-native --state-dir <原账户目录> --panel-origin <原绑定Origin> --issuer-id <原ID> --environment staging|production --output <新绝对路径>`仅导出已注册账户，输出文件包含私钥，必须保存在Git忽略的私密目录。父目录0700、文件0600；禁止覆盖或符号链接。标准输出仅公开账户摘要，不注册新账户、不接受新条款。将`account_jwk`经受控输入写入Worker的`CERTIFICATE_ISSUER_ACCOUNT_JWK` Secret，其他账户绑定字段按[部署文档](../../docs/deployment.md)配置。账户私钥不是节点私钥；节点私钥仍只留Agent。
