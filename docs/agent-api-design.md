# 使用 AI 助手和 PalsProxy API

## 当前实现与调用入口

1. 登录自己的站点，在「API 与自动化」创建有期限的 API Key。列表不能再次显示完整密钥。按需下载该站点的 `/downloads/palsproxy-skill.tar.gz`，解压后将整个 `palsproxy` 目录放入工具的 Skills 目录。
2. 在工具的私密配置中设置 `PALSPROXY_BASE_URL`（例如 `https://panel.example.org`，不带 `/api/v1`）和 `PALSPROXY_API_KEY`。只把 Key 作为 Bearer 凭证发给这个站点。不要粘贴到聊天、提交到仓库或写入订阅模板。
3. 先做一次只读检查。可以告诉 Agent「列出我能使用的来源和各自的节点数，不修改任何配置，不显示订阅地址。」成功后再请求创建或更新订阅。任务结束后可在原页面撤销密钥。已撤销或已过期的密钥可从列表删除，审计记录保留。删除接口 `DELETE /api/v1/api-keys/{id}` 仅支持本人登录会话。

搭建或升级站点请使用[部署 Skill](../skills/palsproxy-deploy/SKILL.md)。服务器上运行的节点 Agent 只用配对取得的机器凭证。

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
