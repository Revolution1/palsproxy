# 账号设置与 GitHub 头像

2026-12-16 在本机 Chrome、隔离 Worker 与 D1 上复核。截图使用合成账号和模拟头像，未读取或修改用户的实际账号。浏览器直接加载 GitHub 头像，并对图片请求禁发 Referer。数字 ID 来自登录绑定，不依赖可能被改名的显示名称。

## 桌面复核

| 窗口 | GitHub 单登录模式 | 保存按钮下沿 | 当前会话表格下沿 |
| --- | --- | ---: | ---: |
| 1920 × 1192 | [中文宽屏](assets/2026-12-16-account-settings/owner-1920.png) | 577 px | 762 px |
| 1440 × 900 | [中文桌面](assets/2026-12-16-account-settings/owner-1440.png) | 567 px | 750 px |
| 1280 × 800 | [英文桌面](assets/2026-12-16-account-settings/owner-1280.png) | 582 px | 760 px |
| 1024 × 768 | [窄桌面](assets/2026-12-16-account-settings/owner-1024.png) | 570 px | 739 px |

在 [原页面](assets/2026-12-16-account-settings/start.png)，1440 × 900 的首屏无法看到保存按钮。调整后左侧编辑资料，右侧查看账号与安全信息，底部查看会话。开启密码登录时，密码表单在安全区域按需展开。[多会话与密码入口](assets/2026-12-16-account-settings/account-zh-CN-desktop.png)

## 操作复核

- [公开资料预览](assets/2026-12-16-account-settings/account-zh-CN-public.png)只显示已保存的资料，不含邮箱。不同成员的分享权限不同，个人预览不展示面向自己的来源清单。
- [空白名称校验](assets/2026-12-16-account-settings/account-zh-CN-validation.png)在字段下显示。简介显示即时字数，取消零写入，保存、刷新和其他成员读取通过。
- [头像加载失败](assets/2026-12-16-account-settings/account-zh-CN-fallback.png)显示首字。已验证旧上传字段和任意头像 URL 均被拒绝，原图片端点返回 404。
- 从[账号菜单](assets/2026-12-16-account-settings/account-zh-CN-menu.png)退出时，[未保存提示](assets/2026-12-16-account-settings/account-zh-CN-logout-guard.png)可取消退出并保留草稿。
- 退出其他会话由[旧列表未更新](assets/2026-12-16-account-settings/revoked.png)改为[自动刷新](assets/2026-12-16-account-settings/account-zh-CN-revoked.png)。保留重试用的原请求标识，认证过期时可从确认框发起同账号验证。验证返回后仍需明确确认退出操作。
- 手机端复核[资料](assets/2026-12-16-account-settings/account-zh-CN-mobile.png)、[中文会话](assets/2026-12-16-account-settings/account-zh-CN-mobile-sessions.png)和[英文会话](assets/2026-12-16-account-settings/account-en-mobile-sessions.png)。按字段纵排并收紧内边距。

## 验证范围

- 本机浏览器覆盖中英文账号设置、资料、会话、API 密钥。GitHub 使用提供方测试数据验证身份不匹配、会话替换和用途绑定。未使用真实 OAuth 登录。独立请求 GitHub 公开头像端点返回 HTTP 200 及图片类型。
- D1 0145 与 PostgreSQL 0101 均已在隔离库应用。PostgreSQL 17 直连通过身份、成员、公开目录、分组和安全契约。对本机实际安装的 RPC 包装函数使用 service_role 执行成员、目录、分组和安全四项契约，传输在本地转接，未访问生产 Supabase 或真实 PostgREST 服务。
- 新会话记录浏览器和系统类别。每个活跃会话约每 15 分钟最多写一次活动时间，连续活跃 24 小时约 96 次更新。头像由浏览器直接请求，Worker 不下载或转码。不据此推断 Cloudflare Free 线上预算通过。
- 上线前先应用所选后端迁移，Supabase 还需重新安装 RPC 包装函数。保留历史上传数据，产品不再读写。
- 本地 Chrome 的 7 项浏览器用例通过，调整会话布局和退出提示后，又通过中英文账号流程及四档桌面宽度复验。
- `pnpm check`、`pnpm build` 通过。`pnpm test` 共 1003 项，998 项通过、3 项跳过。证书环境与会话 ID 两个历史迁移用例因旧测试库缺少新字段或快照未更新而失败，修正测试库后两项定向复验通过，未重复运行全套。
- `pnpm licenses:check` 仍报告已有的 `@img/sharp-libvips-darwin-arm64` 1.3.1 和 1.3.4 缺少许可原文。已移除头像转码依赖并刷新依赖告知。

## 生产发布

2026-12-16 08:53（北京时间），Workers Builds 发布 main `c63d8bfc39628e5648ff563907ccc402cbbecfb1`，Worker 版本 `ef1ce89b-5463-4b19-a50d-6b52fe71cf83` 占 100% 流量。上一版本 `22d0d929-e1a3-49ad-bf00-548d72ffa797` 与新头像字段存在差异，回退前需核对 RPC 返回结构。

- 推送前导出生产 schema，校验归档目录与完整可读性，包含 90 张表的数据段。未执行恢复演练。只应用 0101 并重新安装 RPC，101 项校验和一致。service_role 有执行权限，anon 与 authenticated 均无。
- 线上 Worker 入口 JS、账号页模块、中英文资源和页面入口与本地一致。两个架构的 Agent 包均通过线上摘要和提交号校验，Skill 内容一致。未独立比对远端 WASM。
- 站点初始化、GitHub 登录配置、匿名拒绝、成员目录和已有订阅来源映射通过。所有者头像地址返回 HTTP 200 和 PNG 图片，旧头像接口已从 OpenAPI 移除。发布后收到节点心跳。浏览器连接不可用，未在生产登录会话内目视确认头像。
