# Cloudflare 部署准备

上游站点必须先[发布稳定版](versioning.md#准备一次发布)，再按[生产分支流程](playbooks/deployment.md#上游生产分支)上线。下方手动发布说明仅适用于独立自托管实例。

从仓库根目录执行 `pnpm run build` 默认同时构建面板与 Linux 双架构 Agent，发布后安装包可公开下载。构建依赖、Workers Builds 配置及 systemd 接入见[自托管指南](self-hosting.md#linux-agent-安装包)。

新站点先[选择安装方式](self-hosting.md#选择安装方式)。当前推荐[本地按版本部署到 Supabase](supabase-self-hosting.md)，可以由[部署 Skill](../skills/palsproxy-deploy/SKILL.md)代办。已有站点先查[版本与更新](self-hosting.md#查看升级状态)，不要再次初始化。

下方根模板和构建命令适用于源码部署。试验中的[单文件安装器](self-hosting.md#无仓库安装器)使用已验证的预编译包，不需要在本机编译 Agent。可选的独立升级 Worker 使用自己的 SQLite Durable Object 和双向服务绑定，不添加公开路由。其部署令牌与下文 DNS、ACME 所需的凭据分开管理。

## 发布前核对

- [开发预览按钮](self-hosting.md#首次安装)、普通 Fork 和手动源码发布共用[根模板](../wrangler.jsonc)和 `pnpm run deploy`。更新已有实例先核对 schema、RPC 名、域名、密钥和额外绑定，保留已创建的 Durable Object 类声明。
- 保留模板的四条 Cron、`BACKGROUND_EXECUTION_MODE=durable` 和 `BACKGROUND_RUNNER`。检查账号下其他 Worker 已占的定时任务名额。
- Agent 实时日志和逐台升级复用 `BACKGROUND_RUNNER`。按[发布开关](self-hosting.md#发布开关)核对通知和升级许可。部署脚本自动填入 `BUNDLED_AGENT_VERSION`。对比线上 capabilities 的 `bundled_agent_version`、面板清单的 `agent_version` 和 Agent 清单，并检查 Worker 的 PP_VERSION。
- 默认关闭 D1 写入预算。未设置 `agent_limit` 时没有应用配对数量上限。实际可用容量还受平台套餐和负载影响。

## 站点托管 DNS 配置

只有希望站点为自建节点分配域名时才需要本节。仅发布面板或使用订阅可跳过。请在实际部署的 Worker 配置中保留以下变量，Secret 通过 Cloudflare 的秘密管理功能写入。

1. 设置 `SITE_DNS_ENABLED=true`，为站点生成并长期保留独立 UUID 作为 `SITE_DNS_INSTANCE_ID`。设置 `SITE_DNS_ZONE_ID`（32 位小写十六进制）、`SITE_DNS_ZONE_NAME`（例如 `example.org`）及 `SITE_DNS_TEMPLATE`（例如 `*.n.example.org`）。
2. 用仅限目标区域、具有 Zone Read 和 DNS Edit 权限的令牌设置 Secret `SITE_DNS_TOKEN`。该权限可修改区域内的 DNS 记录，请先核对区域。
3. 如需自动签发，按[账户命令](../apps/agent/README.md#受控签发账户命令)准备对应环境的 ACME 账户，并[导出到 Worker](../apps/agent/README.md#将已有acme账户迁移到原生worker)。配置好下列字段后设置 `SITE_DNS_CERTIFICATES_ENABLED=true`。staging 证书仅供测试，正式环境使用独立 production 账户。
4. 创建节点后依次检查域名解析、签发状态、Agent 加载确认和客户端实际连接。另行检查续期策略。关闭自动派发只阻止新任务，已有任务需单独管理。

自动证书直接在Worker执行原生ACME，无执行器模式开关。配置 `CERTIFICATE_ISSUER_ENVIRONMENT`（默认 staging，正式环境显式 production）、稳定 `CERTIFICATE_ISSUER_ID`、`CERTIFICATE_ISSUER_ACCOUNT_URL` 与 `CERTIFICATE_ISSUER_ACCOUNT_KEY_SHA256`；`APP_ORIGIN` 是持久执行器来源身份。账户 P-256 私钥 JWK 以 `CERTIFICATE_ISSUER_ACCOUNT_JWK` Secret 保存，仅含 kty/crv/x/y/d。公开 CA 根按环境随代码固定打包，避免根合集超过单个配置值限制；操作员显式测试根覆盖字段 `CERTIFICATE_ISSUER_TRUST_ROOTS_PEM` 非必需，不能来自成员请求。
