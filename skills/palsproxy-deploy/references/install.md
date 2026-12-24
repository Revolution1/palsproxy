# 首次安装

本页用于[源码部署](../SKILL.md#源码部署与版本选择)，正式站点按推荐清单在本地构建即可，无需创建个人远端仓库。仅使用官方附件时改读[无仓库安装](standalone.md)。单文件安装器、本机 OAuth 向导和站点的 `/install` 页各有独立的开放条件。

浏览器向导仍待新账号云端验收。仅在推荐记录有 `browser_install_sha256` 时按 docs/self-hosting.md 的「浏览器新装与接管」引导用户在可信面板打开 `/install`。恢复文件含明文密钥，用户自行备份并删除下载副本。部署后仅在本站 `/install/site` 检查数据库。已有项目转接管，无法读取数据库不代表可以初始化。

先按自托管指南固定推荐组合，确认 pp.site.lock.json 已在独立副本中提交。在源码根目录执行 `pnpm run build`，再使用 `work/agent-panel-<面板提交>` 下的迁移工具准备数据库。发布后核对 /downloads/agent/ 下的 install.sh、SHA256SUMS、对应源码和两种 Linux 压缩包。用户要接入节点时，引导其在可信 HTTPS 面板生成配对令牌，复制安装命令到目标 systemd 主机的 Bash 中执行（root 或 sudo）。不要让用户把含令牌的命令贴到对话中。服务立即启动并开机自启，回到面板确认心跳。详见所选源码 docs/self-hosting.md。

先核对站点名、地址及登录偏好，只询问缺失信息。默认用可用的 workers.dev 地址与 GitHub 登录。用户可明确选择 password 或 both。密码模式省去 OAuth 配置，但需在实际套餐上验证密码派生的 CPU 预算。保持个人脚本默认关闭。

1. 在目标账号核对 Worker 名、域名路由和 Supabase 项目。workers.dev 地址须使用账号实际子域名。自定义域名须在同账号托管、无冲突。若已有同名 Worker、已用域名或非空库，先识别实例，转维护流程。不要覆盖。
2. 按 docs/supabase-self-hosting.md 第 2 步，使用仓库外的全新绝对路径执行 `node skills/palsproxy-deploy/scripts/init-instance.mjs "$DIR" github`。最后一个参数选择 github、password 或 both。保留生成的密钥，目录已存在时先核对原文件。
3. 由用户在本机编辑空值，填写 instance.json、install.json、migration.env，准备同目录 supabase-ca.crt 并加密备份。源码流程仅在本机的数据库步骤使用连接串。不要打印密钥或把明文读到聊天中。DATA_ENCRYPTION_KEY 必须与数据库一起长期保管。站点和项目 URL 均无路径和尾斜杠。可选字段见[接管说明](maintenance.md)。
4. GitHub 模式下引导用户创建 OAuth App，回调为站点地址加 `/api/v1/auth/github/callback`，填写对应的客户端 ID 和密钥。按自托管指南第 3 步执行离线计划，核对目标并在获得授权后应用迁移，确认 rpc_installed。
5. 执行 `pnpm run deploy --instance "$DIR/instance.json" --install-secrets "$DIR/install.json"`。默认只校验并打包，核对目标和登录开关。确认密钥已安全备份且获准发布到上述新实例后，同一命令追加 `--apply`。首次发布时上传秘密，实际发布会检查同名 Worker。失败时核对是否已建库、已迁移或已发布，再决定重试范围。勿重新生成密钥。
6. 按[交付与验证](../SKILL.md#交付与验证)检查服务版本与登录配置。用户浏览站点填写初始化密钥、站点资料和所有者邮箱。GitHub 绑定要求已验证主邮箱匹配。密码绑定要求初始化邮箱和 12–128 字符密码。确认可重新登录后可移除云端 SETUP_SECRET，后续升级不再上传 install.json。记录版本和库对应关系，保留 instance.json。
