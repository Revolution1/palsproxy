# 参与 PalsProxy

可从[使用文档](docs/README.md)和[本地实例](docs/local-instance.md)开始。普通问题请提供版本、平台、期望行为、实际结果与合成数据。涉及授权、隐私和凭据的问题请走[安全反馈](SECURITY.md)。

## 本地验证

使用 Git 检出，准备 Node.js 24、根 package.json 指定的 pnpm、Bash、tar、SHA-256 工具与 [Go 工具链](apps/agent/go.mod)。本机开发可用 D1，部署使用 Supabase HTTPS RPC。默认检查不需要云账户。

```sh
pnpm install --frozen-lockfile
pnpm check
pnpm build
pnpm check:worker
pnpm test
(cd apps/agent && go test ./...)
```

构建会生成测试所需的业务 Skill 和两种 Linux 安装包。预检只在本地打包。浏览器及真实客户端验收另需对应运行环境。不要把生产配置、客户数据或云端写操作放进默认测试。

## 提交变更

从最新的 `main` 创建工作分支。外部贡献者请先 Fork，再向上游 `main` 提交 PR。维护者审核改动并等待 GitHub Actions 的 `verify` 通过后合并。请勿使用 `[skip ci]`，缺少必需检查会阻止合并。

合入 `main` 后不会自动上线。`production` 只快进到已通过主线 `verify`、且[清单](docs/versioning.md#更新部署清单)锁定两个正式组件的提交，不接收贡献 PR。PR 检查无需生产凭据。请在 PR 中列出受影响的用户流程、验证结果、跳过项以及数据库迁移和回退影响。只有维护者按[上游生产流程](docs/playbooks/deployment.md#上游生产分支)推进生产分支。

- 一个 PR 解决一个可独立验证的用户问题。说明复现、改动、已验证路径和未覆盖范围。界面改动补充使用合成数据的截图和中英文文案。
- 提交前用 `git diff --cached` 核对暂存内容，推送前检查每个待推提交。测试、示例、提交说明、PR 评论和附件都不得包含真实服务器 IP、SSH 别名、个人目录、云资源标识或控制台链接。图片和压缩包单独检查内容与元数据。
- 保持来源默认私有，授权由服务端执行。涉及分享和订阅时检查撤权后的旧链接。用户脚本只在隔离环境中执行。
- API 变化同步共享契约、OpenAPI 和相应 Skill。新迁移说明适用数据库、备份和恢复方式。不要提交真实密钥、账号配置、原始订阅或生产运行记录。
- 依赖改动同步锁文件和[告知清单](docs/dependency-notices.md)。修改 Agent 发布输入时更新[版本和源码摘要](docs/versioning.md#准备一次发布)。使用第三方代码注明来源与许可。
- 请确认你有权按 [MIT 许可证](LICENSE) 提供原创贡献。第三方代码应注明原许可和修改范围，见 [NOTICE](NOTICE.md)。云端发布由维护者单独处理。

## 可选本地检查

指定 PALSPROXY_SING_BOX_BIN 和 PALSPROXY_MIHOMO_BIN 可校验两种客户端配置。请自行核对客户端来源与摘要。PALSPROXY_MIHOMO_MMDB 可指向已有的 Country.mmdb，以免 Mihomo 在临时目录首次启动时联网下载。指定 PALSPROXY_PLAYWRIGHT_MODULE 为 Playwright 模块绝对路径，必要时用 PALSPROXY_CHROME_BIN 指向本机 Chrome，即可运行自动节点域名的双语桌面与手机测试。上述路径仅在本机设置。
