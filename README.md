# PalsProxy

[自托管与版本升级](docs/self-hosting.md) · Cloudflare Workers + D1

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/Revolution1/palsproxy)

按钮指向上游默认分支，需仓库公开且包含部署入口。当前仅完成本地预检。

开发先读[项目目标与约束](docs/project-constraints.md)：控制面完全部署于Cloudflare，优先验证Free额度；节点Agent留在节点服务器，sub2api仅测试。当前存在的外置签发/抓取实现是待消除的架构差距，不是新增部署前提。

朋友之间共享代理资源，也可以只管理自己的私人订阅。

维护者与 coding agent 的操作入口：[Playbook 索引](docs/playbooks/README.md)，包含测试、部署、线上调试、Agent/客户端联调、探测、备份恢复、凭证清理和发布验收。当前事实以 [项目状态](docs/status.md) 为准。

## 状态

本地版本已接入站点初始化、密码/GitHub 认证流程、成员与分组、受限 API Key、手动/URL/自建来源、共享和 IP 名额、订阅下载、JSON 模板与隔离 JavaScript 编排。Agent 已支持按成员授权的 Trojan TCP+TLS、用量和在线上报、证书/DNS 检查及系统资源监控。网页支持中英文，模板与脚本通过 API 上传并可在本地或网页试运行。

本地核心链路与 Agent 已通过测试；真实前端按已确认演示与业务流程对照验收，整改记录见 [真实前端对齐](docs/records/2026-11-02-live-ui-alignment.md)，本地验收记录见 [本地验收](docs/records/2026-11-02-local-acceptance.md)。当前订阅目标为 Mihomo，来源协议为 SS/Trojan，自建运行组合为 Trojan TCP+TLS。协议/客户端扩充、外部 GitHub 登录联调及 Cloudflare 实际部署验收继续按后续计划推进。具体支持与验证边界见 [客户端验证矩阵](docs/client-compatibility.md) 和 [当前状态](docs/status.md)。

## 本地开发

需要 Node.js 24+、pnpm 11.25.0；修改 Agent 时另需 Go 1.27+。

```sh
pnpm install
pnpm dev:web  # 会话内演示，刷新重置
# 真实实例的迁移、初始化密钥和启动步骤见 docs/local-instance.md
```

真实开发入口为 pnpm dev:live；它将 /api 转发到本地 Worker 的 8787 端口。正式构建不会包含演示应用入口。

```sh
pnpm check
pnpm test
pnpm build
pnpm check:worker
cd apps/agent && go test ./... && go run ./cmd/palsproxy-agent version
```

`pnpm build` 构建页面；`pnpm check:worker` 仅打包验证，不发布。

## 目录

- `apps/web`：React + Vite 页面。
- `apps/worker`：Hono API、Workers 静态资源入口。
- `apps/agent`：Go Agent，包含受控抓取、配对、托管 Trojan 节点、用量补报和监控。
- `packages/contracts`：版本化共享数据契约。
- `packages/subscriptions`：订阅编排纯逻辑。
- `packages/database`：D1 版本化迁移。
- `docs`：产品约定、架构与实施顺序。

本地 D1 与隔离 QuickJS 执行器已验证；远程 Cloudflare 资源尚未创建。云端绑定、运行预算及外部 OAuth 回调需在实际部署环境验收。项目许可证尚待所有者决定。

认证配置与本地测试见 [authentication](docs/authentication.md)，中英文支持见 [internationalization](docs/internationalization.md)。

## 设计入口

- [业务逻辑与流程](docs/business-design.md)
- [页面与交互规划](docs/pages-and-flows.md)
- [Coding agent API 契约](docs/agent-api-design.md)
- [实施顺序与验收](docs/implementation-plan.md)
- [PalsProxy 产品 skill](skills/palsproxy/SKILL.md)（通过能力发现和 API Key 操作已实现业务，未安装到个人环境）

## 开发入口

从 [文档索引](docs/README.md) 和 [当前状态](docs/status.md) 开始，直接使用上面的 pnpm 和 Go 命令开发验证。`references/` 存放本地参考代码，已被 Git 忽略；来源与阅读位置见 [参考代码指引](docs/references.md)。

Cloudflare 环境的配置、秘密、迁移和运行验收见 [部署准备](docs/deployment.md)。部署示例位于 apps/worker/wrangler.deploy.example.jsonc，填写实际账户、D1 和域名后保存在已忽略的 wrangler.deploy.jsonc。
