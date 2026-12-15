# Supabase 一键部署与配对上限

根目录 Wrangler 模板使用 Supabase HTTPS RPC，保留后台任务 DO，去掉 D1 绑定和预算 DO 绑定。写入预算为 off。用户先在自己的 Supabase 项目应用原生迁移并安装 RPC，按[首次安装](../self-hosting.md#首次安装)填写项目 URL、站点地址和五个 Worker Secrets。数据库口令仅用于迁移。

Supabase 的配对上限仅取显式 agent_limit。无上限时不显示旧版容量估算。登录保护、业务配额和存储清理保持原逻辑。已有生产站点在此前迁移时已关闭 D1 写入预算，首次发布时 Cloudflare 返回 provisioned_class_missing_from_config。已有命名空间要求保留 DatabaseBudget 的 exports 声明，运行时不绑定 DATABASE_BUDGET，也不启用写入保护。

本地验证通过：

- 模拟按钮生成的仓库副本，用替身 Wrangler 确认只预检和发布，无 D1 命令。临时实例配置分别带首次密钥和不带首次密钥执行真实 Wrangler dry-run，均以 postgres 和 off 打包。
- pnpm check、pnpm test 和 pnpm build 通过。992 项通过，3 项跳过。部署测试覆盖已有 Worker、空实例、项目冲突、秘密与旧库绑定检查。
- 无头 Chrome 使用隔离登录和模拟的 PostgreSQL 容量响应，核对中文桌面、英文移动端。配对数达手动上限时禁用添加按钮，无显式上限时恢复按钮且不显示 D1 额度提示。

未在全新云账号实际走完按钮创建资源、OAuth 绑定和自动发布。
