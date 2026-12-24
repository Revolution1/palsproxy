# 登录与邀请

默认使用 GitHub 登录。部署者先按[自托管指南](supabase-self-hosting.md)配置 OAuth App。邮箱密码登录默认关闭。加入已有站点需要邀请，详见[朋友圈与权限](circle-access.md)。

## 安装时的三种授权

- **站点登录**。选 `github` 或 `both` 时，为站点创建 GitHub OAuth App。仅选择 `password` 时无需这个应用。已有站点修改登录方式之前，先保留一条所有者可以使用的登录路径。
- **部署工具**。单文件安装器使用 GitHub CLI 获取和核验发布物，使用 Wrangler 操作自己的 Cloudflare 账号。即使站点只允许密码登录，也要为安装器准备这些工具。实验性的[本机网页授权](self-hosting.md#本机网页授权)还需专用云平台 OAuth 应用。
- **后续升级**。可选的[独立升级 Worker](self-hosting.md#独立升级-worker)使用专用部署令牌。成员登录、PalsProxy API Key 和 GitHub OAuth App 均不能替代这项云平台授权。启用安装器不会默认允许自动补丁。
- **上游站点立即升级**。启用 GitHub 登录且已配置 OAuth App 时，服务端使用该应用的 Client ID 和 Client Secret 向 `api.github.com` 实时核对本项目的公开发布、分支和标签。该请求不使用成员令牌，不跟随重定向，不写入缓存。前端、原始文件下载和 Deploy Hook 均不接收这些凭据。独立自托管站点无需为此配置 OAuth App。

## 配置

| Worker 配置                 | 默认         | 用途                                                            |
| --------------------------- | ------------ | --------------------------------------------------------------- |
| APP_ORIGIN                  | 仅本地可省略 | 正式站点的 HTTPS origin，不带路径；认证回调与 Origin 校验使用它 |
| AUTH_GITHUB_ENABLED         | true         | GitHub 入口开关；缺少凭证时显示未就绪                           |
| GITHUB_CLIENT_ID            | 无           | GitHub OAuth App 的 Client ID                                   |
| GITHUB_CLIENT_SECRET        | 无           | 通过 Worker Secret 配置，不进入 Git                             |
| AUTH_EMAIL_PASSWORD_ENABLED | false        | 测试环境可显式设置 true；不会开放匿名注册                       |
| AUTH_CONFIG_REVISION        | 1            | 正整数；每次切换登录配置须递增，防止旧部署恢复权限              |
| SETUP_SECRET                | 无           | 初始化及首次所有者绑定的部署凭证；绑定完成后可移除              |
| DATA_ENCRYPTION_KEY | 无 | 32 字节随机密钥的小写十六进制（64 字符），加密含秘密的创建重试响应 |

本地配置示例见 apps/worker/.dev.vars.example，仅包含非秘密设置。真实凭证保存在已忽略的 .dev.vars，不在命令参数、聊天或日志中传递。使用 pnpm dev:live 时 APP_ORIGIN 应为 Vite 输出的浏览器 origin（例如 http://127.0.0.1:5173）；直接使用 Worker 页面时使用其 origin（例如 http://127.0.0.1:8787）。不能混用 localhost 与 127.0.0.1。

开关必须是 true/false；非法值、版本倒退、同一版本下修改开关返回配置错误，不静默回退。业务数据库持久化策略版本；任何新配置版本都使旧密码会话失效，包括未收到请求的中间关闭版本。GitHub 会话不会仅因密码配置版本变更而失效；观察到 GitHub 开关变化会增加其独立代次。第一版部署切换需按序生效，GitHub 关闭/重开应验证关闭版本已经应用；后续后台配置操作将把开关与撤销统一提交。

例如测试启用为 password=true/revision=1；关闭为 false/2；重新开启为 true/3。不是仅隐藏登录表单，直接 API 也检查开关。两个入口都不可用时明确显示未就绪。

## 首次使用

1. 云端先完成 [Supabase 迁移和 Worker 发布](supabase-self-hosting.md)。本地开发可用 [D1 测试环境](local-instance.md)。启动后初始化站点与待绑定的所有者。
2. GitHub：创建 OAuth App，回调填写 APP_ORIGIN + /api/v1/auth/github/callback；在页面输入初始化密钥并使用 GitHub 登录。已验证的 GitHub 主邮箱须与初始化邮箱一致，且必须有初始化授权；不能仅凭邮箱认领 owner。
3. 仅用于测试或显式开启的密码模式：页面或正式 bootstrap API 用初始化密钥、初始化邮箱和 12–128 字符密码完成首次所有者绑定。密码证明的是部署者授权，不把邮箱标为已验证。此入口只允许 pending owner 一次绑定，不是测试后门或通用注册/重置入口。
4. 已绑定所有者/管理员可创建 72 小时一次性邀请；可限定接收邮箱。新朋友经 GitHub 登录后消费邀请；已有成员正常登录无需邀请。相同邮箱但不同 GitHub 身份不会自动合并。
5. 已登录成员可在开启密码功能时设置密码；密码会话需当前密码且登录不超过 10 分钟，GitHub 会话需最近 10 分钟认证。改密撤销旧密码会话。找回密码尚未开放。

邀请链接使用 fragment，网页读取后从地址栏移除；重载丢失待消费邀请时重新打开原邀请。邀请列表、撤销和创建重试已实现：需同一凭证及 Idempotency-Key；24 小时内可重试交付，已消费、撤销或过期后拒绝。邀请可由 owner/admin 会话或有 invitations:manage 的 Key 管理。单次消费、身份绑定和成员创建已经在数据库同一批次提交，失败回滚不会吞掉邀请。

## 创建 API 密钥时验证身份

创建密钥需要最近 10 分钟内认证的网页会话。启用并配置好 GitHub 登录后，可从创建弹窗直接前往 GitHub 验证，使用当前成员已绑定的 GitHub 账号。返回后检查名称和有效期，再点击「创建密钥」。取消或账号不符时可以重新验证。当前标签页仅临时保存成员编号、名称、有效期和草稿截止时间，10 分钟内可恢复，返回即清除，不保存密钥。

网页调用 `POST /api/v1/auth/github/start` 并传入 `{"reauthenticate":"api_key"}`。该模式要求已登录，不能与邀请或首次绑定混用。账号设置传入 `{"reauthenticate":"account"}`。一次性事务绑定发起会话和操作目的，回调验证同一会话和 GitHub 身份后才签发替代会话并撤销旧会话，分别返回密钥页或账号设置。未启用 GitHub 时沿用原登录流程。

## 安全与会话

- GitHub 使用 oauth4webapi、state、S256 PKCE、HttpOnly 浏览器绑定 cookie、10 分钟一次性事务；只请求 user:email，不申请仓库权限。上游 token 只用于读取身份，不保存或交付给前端。
- 密码使用 @noble/hashes scrypt（N=16384,r=8,p=5，随机盐），与测试使用同一实现；每 isolate 最多同时两次派生，另有 D1 原子 IP/账户频率限制。密码限制 12–128 字符；未知用户同样进行哈希校验以避免廉价枚举。
- 会话为随机 token，数据库仅保存摘要；7 天绝对期限。HTTPS 使用 __Host-palsproxy_session，HttpOnly/Secure/SameSite=Lax；本地 HTTP 使用不带 __Host 的开发 cookie。
- 所有认证写 API 要求同源 Origin + JSON，CLI 测试也须提供 Origin。服务端每次校验成员状态、方法代次和凭证版本；不能从 cookie 缓存角色。
- 已观察到停用的会话被撤销；管理切片停用/恢复必须同时持久化撤销，不能仅修改 status。管理 API 已在事务中实现停用与撤销，恢复不会复活旧凭证。
- 登录页和数据查询不写密码、上游 token 或邀请原文日志。API 错误码稳定，网页按错误码本地化；不直接显示未知服务端错误细节。

## 已实现 API

以运行实例的 capabilities/OpenAPI 为准：auth/methods、auth/session、auth/password/login、auth/password/bootstrap、auth/password、auth/logout、auth/github/start、auth/github/callback，以及 GET/POST invitations、POST invitations/:id/revoke。普通写接口使用 JSON，cookie 认证与 Origin；密码 bootstrap 的 setup_secret 在 JSON 中，实例 setup 仍使用 Bearer。邀请使用统一业务认证，Bearer 调用可不带 Origin；其他认证端点仍要求会话/同源。API Key 已实现限定的圈子/管理操作，见 circle-access.md；不接受部署秘密替代用户 API Key。

## 本地验证与上线边界

pnpm test 在隔离 Miniflare D1 中执行真实认证与权限规则；GitHub 网络使用受控响应夹具验证协议，不冒充真实 GitHub 联调。浏览器在本地 workerd 验证初始化、密码登录、退出、语言切换及刷新保留。没有远程部署或真实 GitHub 凭证。

密码派生是 CPU 密集操作。Cloudflare Workers Free 当前每请求 CPU 额度为 10ms；本地成功不证明密码模式能满足免费线上额度，部署前必须测真实 CPU，不能降低哈希成本换取“免费”。默认生产路径为 GitHub，密码主要用于本地/CI 自动化。参考 [Workers 限制](https://developers.cloudflare.com/workers/platform/limits/)、[OWASP 密码存储](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html)、[GitHub OAuth 流程](https://docs.github.com/en/apps/oauth-apps/building-oauth-apps/authorizing-oauth-apps)。

固定的本地 owner 和普通成员账号见 [测试账号约定](test-accounts.md)，仅用于隔离开发环境。

邀请入口会提示格式错误的空/损坏/重复参数，并在读取后清除地址片段；同一标签页打开新的邀请也会重新解析。格式正确但 GitHub 未就绪时，页面明确提示联系管理员，已有账号仍可使用已开启的密码登录。是否过期、撤销或已消费由 GitHub 加入流程的服务端事务验证，前端不把格式正确等同于邀请有效。

## 本人会话列表

GET /api/v1/auth/sessions 仅允许浏览器会话读取本人有效登录记录，每页最多 50 条。返回独立公开 ID、登录方式、登录与到期时间、current、全量计数及 next_cursor。公开 ID 无法用于登录。

D1 0145 和 PostgreSQL 0101 新增 device 和 last_active_at。新会话只保存从登录请求识别出的浏览器和系统类别，不保存原始 User-Agent、设备名或 IP。旧会话缺失的信息显示为未知。最近活动按会话认证请求更新，包括网页自动刷新，同一会话最多约每 15 分钟写一次。它不能证明本人当时正在操作或使用代理。

## 退出其他会话

迁移 0049 后，POST /api/v1/auth/sessions/revoke-others 接受空 JSON 对象与 Idempotency-Key，只允许最近 10 分钟认证的本人浏览器会话。服务端在同一事务重新检查凭证有效性和登录时间，撤销其他会话、保存结果并写入一次审计。返回 revoked_count 为首次执行时的其他有效会话数。其他已失效但未标记撤销的会话也一并收紧。

请求键按当前会话隔离。同一键重试返回原计数，首次执行后新登录的会话继续有效；新的明确操作使用新键。回执保留到授权会话被清理，由外键级联删除，避免回执过期后重试变成新操作。重试仍需有效且近期认证的当前会话。API Key、订阅链接和其他成员的会话均保持原状态。

网页提供确认、取消、错误保留与同键重试。成功后刷新列表并隐藏无效操作。近期认证不足时，GitHub 登录用户可从确认窗口直接重新验证并返回账号设置，再次确认退出其他会话。密码用户可退出后重新登录。
