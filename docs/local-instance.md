# 本地真实实例

当前真实实例已实现初始化、认证、圈子、手动/URL/自建来源与支持格式的订阅下载。初始化后需按 [认证配置](authentication.md) 绑定所有者再登录；自建节点、监控、模板与脚本的当前验证范围见 当前状态。完整旧演示仍用 `pnpm dev:web`，数据仅在浏览器内存；不要用演示角色选择器验证权限。

## 准备

1. 安装锁定依赖：`pnpm install --frozen-lockfile`。
2. 在 `apps/worker/.dev.vars` 中配置 `DATA_ENCRYPTION_KEY`（32 字节随机值的 64 位小写十六进制），并配置 `SETUP_SECRET`，使用密码管理器生成至少 32 字符随机值（最多 256），仅保存在本地。此文件已被忽略，不要把真实密钥放命令参数、聊天、URL 或日志。不要覆盖已有本地配置。首次本地体验可在该文件明确设定 AUTH_GITHUB_ENABLED=false、AUTH_EMAIL_PASSWORD_ENABLED=true、AUTH_CONFIG_REVISION=1，并将 APP_ORIGIN 设为实际浏览器访问的来源。已初始化的站点需按[认证说明](authentication.md)提高修订号。
3. `pnpm db:migrate:local`：只迁移本机 D1。首次需有已构建的前端时先运行 `pnpm build`。
4. `pnpm dev:api`：构建真实 SPA，并以本地配置启动 Worker，默认 `http://localhost:8787`。
5. 打开该地址填写站点名称、所有者名称、邮箱及部署初始化密钥。需要前端热更新时另启 `pnpm dev:live`，访问其输出地址，API 自动转发到 8787。

配置 `wrangler.local.jsonc` 的 D1 ID 是本地占位符，不能用于远程部署。默认本地数据在 Worker 的 `.wrangler/state`，重启或浏览器刷新不会清空。`--persist-to` 用于隔离测试数据时，迁移和 dev 必须使用同一个目录。不要把删除数据库当作普通重新初始化流程。

仓库的运行兼容日期固定为 2026-08-06，以匹配已验证的本地 Miniflare/workerd；不是跟随当天日期。升级运行时需同步两份 Wrangler 配置、测试与兼容验证。云端按[自托管指南](supabase-self-hosting.md)配置 Supabase。

## URL 来源服务

URL来源直接使用Workers原生fetch，保存后由既有后台任务导入。无需单独启动抓取服务；导入失败会保留来源和安全错误码，可按当前刷新间隔重试。

## API 与状态

- `GET /api/health` 仅证明进程可响应，不能代表存储、登录或订阅可用。
- `GET /api/v1/capabilities` 与 `/api/v1/openapi.json` 返回实际实现的操作与共享 schema；支持格式和功能以实例实时返回为准，不能把设计文档中的待办当作可调用 API。
- `GET /api/v1/system/status` 只显示是否初始化、站点名及准备状态，不公开所有者邮箱。无绑定或未迁移返回 503，页面提供重试。
- `POST /api/v1/setup` 接受 `siteName`、`ownerName`、`ownerEmail`，必须带部署密钥的 Bearer header 与 16–128 位 `Idempotency-Key`。请求最多 4096 字节，仅 JSON；浏览器 Origin 必须匹配 API origin，CLI 可不带 Origin。无开放 CORS。
- 新初始化 201，同一幂等键/归一化请求重放 200，其他初始化请求 409。网络结果未知时保留原请求和幂等键重试；页面重载丢失待重试键时先读状态，不要直接再次创建。
- 实例、所有者和审计在一个 D1 batch 中原子写入，失败全部回滚。永久 singleton 锁不依赖成员数量，不因删除成员而开放初始化。
- 初始化后的所有者仍是 `pending_verification`；需凭初始化授权完成 GitHub 或显式开启的密码绑定后才可登录。记录成功不是身份验证成功。API Key 继承当前成员的业务权限，签发需要最近认证的真实会话及 DATA_ENCRYPTION_KEY。
- 完成所有者绑定后可从部署配置移除 SETUP_SECRET，彻底关闭初始化认证入口；锁仍持久保留。密钥被移除后重放不会绕过认证。

实际部署使用 HTTPS，配置准备与云端运行验收见 [部署准备](deployment.md)。

## 验证

依次运行 `pnpm check`、`pnpm build`、`pnpm test`、`pnpm check:worker`。最后一步用已构建的产物执行本地预检。测试使用虚构数据和本地 Miniflare D1，不连接远程数据库。浏览器验收：错误密钥可重试且安全字段不丢失；成功后刷新/Worker 重启状态保留；存储不可用不能回退演示。

D1 batch 事务行为参考 [Cloudflare D1 API](https://developers.cloudflare.com/d1/worker-api/d1-database/)；本地隔离参考 [本地开发文档](https://developers.cloudflare.com/d1/best-practices/local-development/)。
