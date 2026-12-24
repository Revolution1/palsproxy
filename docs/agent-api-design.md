# 使用 AI 助手和 PalsProxy API

## 当前实现与调用入口

1. 打开「API 与自动化」，点击「复制接入指令」，把指令发给能访问本站的 AI 助手。助手可以直接读取本站的 `/skills/palsproxy/SKILL.md` 和相关文档，查询公开接口不需要密钥。在线读取仅用于当前任务。若需安装到本地，在页首打开「开发者文档与手动安装」抽屉，下载压缩包，解压后将完整的 `palsproxy` 文件夹放入工具的技能目录。
2. 创建密钥或使用已保存的密钥。默认选择 7 天，若站点定期密钥上限更短则采用该上限。选「永不过期」后，密钥不会自动失效，请在停用工具或密钥泄露时及时撤销。密钥只在创建时显示，列表无法找回原文。
3. 在助手或脚本的私密环境变量中设置 `PALSPROXY_BASE_URL`（站点地址，例如 `https://panel.example.org`，不带 `/api/v1`）和 `PALSPROXY_API_KEY`（密钥原文）。保存后重新加载助手。仅向本站发送 Bearer 凭证，不要将密钥写入聊天、仓库、日志或订阅模板。
4. 点击「复制验证指令」，让助手只读列出订阅名称。成功返回空列表也表示账户验证通过。仅能读取公开接口时仍需验证密钥。完成后可从任务示例中选择一个指令，展开阅读或直接复制。

撤销密钥后，使用它的工具将失去访问权限。已撤销或过期的密钥可从列表删除，审计记录保留。删除接口 `DELETE /api/v1/api-keys/{id}` 仅支持本人登录会话。

## 选择合适的助手

| 任务 | 使用的入口 | 权限 |
| --- | --- | --- |
| 安装、接管、备份或从站点外部署 | 仓库里的[部署 Skill](../skills/palsproxy-deploy/SKILL.md)，支持[一句话安装](../README.md#让-ai-助手帮你部署) | 使用站点所有者的本机环境和云平台授权，首次建站无需 PalsProxy API Key |
| 使用已有站点，管理来源、订阅或服务器 | 「API 与自动化」提供的[业务 Skill](../skills/palsproxy/SKILL.md) | 站点 API Key 继承当前成员的权限 |
| 核对站内升级状态、确认允许的目标或设置维护窗口 | 业务 Skill 的[站点升级接口](../skills/palsproxy/references/fields.md#站点升级) | 仅站点所有者，须先核对站点能力和用户授权 |
| 运行 Linux 节点、上报心跳 | [节点 Agent](agent-usage.md) | 单台机器的配对凭据 |

下载的业务 Skill 不包含部署脚本。不要在站点 API、合并脚本或聊天中传入 Cloudflare 令牌、Supabase 密钥、数据库连接串或 Deploy Hook。独立实例的安装方式和验收状态见[自托管指南](self-hosting.md#选择安装方式)。

成员的 API Key 继承本人当前业务权限。服务端按每次操作检查 Key 有效性、成员状态、角色、资源所有权和分享授权。密钥管理等要求近期登录的动作使用本人会话。[产品规则](product-rules.md)

网页和 AI 助手使用同一套业务 API。普通成员选择来源后一次保存订阅，再按客户端格式领取链接。详细流程见[业务 Skill](../skills/palsproxy/SKILL.md)。

## 调用与验证

使用 Node.js 24 做只读检查。把示例地址换成你的站点地址。下列命令不读取 API Key，只检查接口发现是否返回 JSON。

```bash
PALSPROXY_BASE_URL=https://panel.example.org node --input-type=module <<'JS'
const site = new URL(process.env.PALSPROXY_BASE_URL)
for (const path of ['/api/v1/capabilities', '/api/v1/openapi.json']) {
  const res = await fetch(new URL(path, site), { redirect: 'error' })
  if (!res.ok) throw Error(path + ' HTTP ' + res.status)
  const body = await res.json()
  if (path.endsWith('openapi.json') && !body.paths) throw Error('Missing paths')
  console.log(path, res.status)
}
JS
```

- 调用业务接口时使用 `Authorization: Bearer <API Key>`，由工具从私密配置读取。401 时核对目标实例、凭证、到期时间和撤销状态。403 时检查当前角色、所有权及该操作是否要求浏览器会话。
- 列表按接口约定分页。若有 `next_cursor`，保持原筛选条件并原样传回。只返回用户请求的字段。
- 需要 `If-Match` 时使用当前资源版本。遇到版本冲突先重新读取并比较差异。只有接口支持幂等时，才用原 `Idempotency-Key` 和相同请求体重试。429 时遵循 `Retry-After`。
- 订阅保存后检查默认链接是否可领取。配置下载成功后，用目标客户端单独验证实际连接。请勿在日志或工单中打印链接、原始配置或密钥。
- 上传模板或脚本前阅读[示例与试运行说明](../skills/palsproxy/references/recipes.md)。先试运行，用户要求应用时再更新订阅。脚本需要站点启用隔离执行。

## 成本与流量记录

来源的创建/编辑契约已包含 record，服务器通过 /machines/{id}/record 管理记录。字段包含月度成本、币种、月度流量和备注，具体请求与权限以 OpenAPI 为准。自建来源引用服务器记录。

个人订阅通过 /subscriptions/{id}/record 独立更新或清空私人记录，真实详情页已接入；规则见 subscriptions.md。记录字段仅用于展示，不参与代理配置或流量限制，也不得进入公开订阅下载响应。


节点配置更新不应阻断成员撤权或使已提交 DNS 操作永久无法核对。prepared 仍绑定精确节点版本，版本变化后只能取消并重新预览；submitting/unconfirmed/conflict 允许当前节点版本高于原版本，只读核查原域名/原意图。所有者、有效身份、Key 有效性、DNS 授权版本、区域/域名和绑定 CAS 仍在提交时复核。成功后保存原操作版本的绑定快照，不覆盖当前节点配置，不重发外部写入。替换授权按原操作域名选择，而非新节点域名。

证书观测增加可选 reload_state：loaded 表示当前文件材料通过校验并加载，retained_previous 表示更新失败后重新校验并保留旧材料。字段缺失仅表示旧 Agent 未提供信息。节点健康 certificate 层可为 warning；过期/失效证据不能报告新鲜警告或成功。
