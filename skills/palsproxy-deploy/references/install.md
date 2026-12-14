# 首次安装

在源码根目录执行 `pnpm run build`。发布后核对 /downloads/agent/ 下的 install.sh、SHA256SUMS 和两种 Linux 压缩包。用户要接入节点时，引导其在可信 HTTPS 面板生成配对令牌，复制安装命令到目标 systemd 主机的 Bash 中执行（root 或 sudo）。不要让用户把含令牌的命令贴到对话中。服务立即启动并开机自启，回到面板确认心跳。详见所选源码 docs/self-hosting.md。

先询问站点名、地址及登录偏好。默认用可用的 workers.dev 地址与 GitHub 登录。用户可明确选择 password 或 both。密码模式省去 OAuth 配置，但需在实际套餐上验证密码派生的 CPU 预算。保持个人脚本默认关闭。

1. 在目标账号核对 Worker 名、域名路由和 D1 列表。workers.dev 地址须使用账号实际子域名。自定义域名须在同账号托管、无冲突。若已有同名 Worker、已用域名或非空库，先识别实例，转维护流程。不要覆盖。
2. 获得创建授权后用 `pnpm exec wrangler d1 create "$DB_NAME"` 新建专用库，多账号显式指定 CLOUDFLARE_ACCOUNT_ID。若 CLI 提示改仓库配置则拒绝，记录真实 UUID。不要重复创建失败后已存在的资源。
3. 在仓库外建立每实例独立的私有目录 DIR（绝对路径，Unix 权限 0700）。写入 instance.json，替换下列示例值。INSTANCE_ORIGIN 只填 HTTPS 来源，无路径、端口或尾斜杠。自定义域名会绑定并关闭 workers.dev。

```json
{
  "CLOUDFLARE_ACCOUNT_ID": "<32 位账号 ID>",
  "INSTANCE_NAME": "my-circle",
  "INSTANCE_ORIGIN": "https://my-circle.<账号子域>.workers.dev",
  "INSTANCE_D1_ID": "<D1 UUID>",
  "INSTANCE_AUTH": "github",
  "INSTANCE_AUTH_REVISION": "1",
  "INSTANCE_SCRIPT_EXECUTION_ENABLED": "false"
}
```

4. 只在首次安装运行 `node skills/palsproxy-deploy/scripts/new-secrets.mjs "$DIR/install.json"`。已存在则停止生成，原样复用。文件仅供用户本地查看、备份，禁止打印或读取到聊天上下文。DATA_ENCRYPTION_KEY 必须和库一起长期保管，SETUP_SECRET 用于首次初始化和绑定。
5. github 或 both 模式引导用户在 https://github.com/settings/applications/new 创建 OAuth App。Homepage 填站点地址，回调为站点地址加 `/api/v1/auth/github/callback`。用户在本地 JSON 另加 GITHUB_CLIENT_ID 和 GITHUB_CLIENT_SECRET 两个字符串。password 模式只需生成的两项。保持文件权限 0600。
6. 执行 `pnpm run deploy --instance "$DIR/instance.json" --install-secrets "$DIR/install.json"`。默认只校验并打包，核对目标和登录开关。确认密钥已安全备份且获准发布到上述新实例后，同一命令追加 `--apply`。它应用 D1 迁移并随首次发布上传秘密。失败时核对是否已建库、已迁移或已发布，再决定重试范围。勿重新生成密钥。
7. 按 SKILL.md 验证。用户浏览站点填写初始化密钥、站点资料和所有者邮箱。GitHub 绑定要求已验证主邮箱匹配。密码绑定要求初始化邮箱和 12–128 字符密码。确认可重新登录后可移除云端 SETUP_SECRET，后续升级不再上传 install.json。记录版本和库对应关系，保留 instance.json。
