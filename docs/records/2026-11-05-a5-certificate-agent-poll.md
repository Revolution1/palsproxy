# A5 Agent 自动准备证书请求

managed 命令接入 RunWithCertificates，私钥库位于 certificate_dir/requests，由已验证的本机配置决定。0700 目录、0600 bbolt 文件、面板/机器身份绑定与原子持久化均复用 certrequest；不新增远端路径选择或私钥上传。路径经过现有父目录解析，拒绝位于身份/用量树内及请求目录符号链接，避免用量备份夹带密钥。

独立循环先拉取有效任务，有任务再读取当前配置，核对节点、版本、TLS 名称后 Prepare 并提交。每轮网络预算 30 秒；正常 30 秒轮询，普通错误从 60 秒退避至 5 分钟。单个本地存储失败不阻断其他已有请求；未知回执不更换密钥，重启继续使用原请求。404/409 跳过已失效任务；401/403 机器身份拒绝终止托管。父流程退出会取消并等待准备请求，之后才关闭存储。

准备循环不更新 Fleet 证书，不伪造发行/部署状态，不阻塞原心跳与用量循环。状态输出只含固定阶段和数量，并对不变状态去重。旧面板没有接口时保持 poll_failed 并退避，不把 404 当作机器撤销。

专项覆盖提交失败后的重启同 CSR、过期配置不生成密钥、满库仍重试已存请求、退避/状态去重、撤销、取消在途 HTTP、CLI 自动轮询、退出再启动、私有文件与路径隔离。原 managed TLS 集成在准备接口失败时仍完成真实握手。

新增真实 Worker/Go CLI 联调：先用当前节点配置和 DNS 授权创建任务，真实 managed 自动生成并提交，Worker 用正式签名验证接受为 csr_ready；实际监听仍提供原证书指纹。停机后诊断命令从同一本地库重读，指纹与服务器回执一致。原诊断命令新增显式 --allow-local-http 测试开关，仅 IP 字面量回环，默认 HTTPS；额外测试拒绝普通域名、localhost 与非回环地址。初次联调的最后重读因未支持该显式开关失败，修复后最终联调通过。

边界：这不是 CA 签发、续期或证书部署完成；当前仍使用外部证书启动代理。首次自动签发后启动监听、CA 订单/TXT 清理/发行回传、证书激活与节点页面状态仍需继续。无 UI 修改，不以旧截图作新页面验收。全计划保持未完成。

验证：最终 Go 全包与 managed/control/CLI race 通过；真实 Worker/CLI 集成 1 项通过。pnpm check、pnpm build 通过；完整 pnpm test 479 项通过、0 失败/跳过。日志：/tmp/palsproxy-certificate-poll-go.log、/tmp/palsproxy-certificate-poll-race.log、/tmp/palsproxy-certificate-poll-integration.log、/tmp/palsproxy-certificate-poll-check.log、/tmp/palsproxy-certificate-poll-build.log、/tmp/palsproxy-certificate-poll-tests.log。
