# 从成员共用凭证迁移到按订阅计量

适用于使用自建入口的旧站点。已用 v0.1.1 的 D1 0145 和 PostgreSQL 0103 结构进行本地升级演练。首次安装的空库走常规部署。工具只在升级时运行，数据库结构迁移与数据补齐是两个步骤。

**对使用者的影响**　已有订阅和默认、命名链接保留原地址、名称与启停状态。多个设备导入了同一订阅时仍共用计量。自建节点的认证参数会换新，切换后每台设备都要刷新原订阅。只复制过静态配置的人需要重新获取配置。旧流量仍保留在成员账上，切换后从新凭证开始记分订阅用量。外部机场和手工节点的凭证不变。

## 1. 在旧库只读预检

先核对站点、备份和目标版本。使用目标版本仓库的依赖和 Node.js，从根目录运行[迁移工具](../../apps/worker/tools/migrate-subscription-access.ts)。在仓库外受控目录或已确认未跟踪的本地目录保管仅自己可读的配置。不要把密钥放进命令参数、终端记录、工单或 Git。

| 目标 | 私有环境文件需要的字段 |
| --- | --- |
| Supabase | 沿用[迁移连接和 CA](../supabase-self-hosting.md#3-创建数据库和-rpc)的 `DATABASE_URL`、`DATABASE_CA_CERT_PATH`，加上站点原有的 `DATA_ENCRYPTION_KEY`。按实际 schema 传参。直连仅供迁移 |
| D1 | `CLOUDFLARE_ACCOUNT_ID`、`D1_DATABASE_ID`、`CLOUDFLARE_API_TOKEN`、原有的 `DATA_ENCRYPTION_KEY`。使用 [D1 查询接口](https://developers.cloudflare.com/api/d1/methods/query/)，检查账号和库 ID，按阶段授予目标库所需读写权限 |

以下命令选择与站点对应的一条。`DIR` 指向私有目录，`SCHEMA` 为待迁移的 PostgreSQL schema。未指定操作时只读，可以在旧表结构上执行。

```sh
node apps/worker/tools/migrate-subscription-access.ts --provider postgres --schema "$SCHEMA" --env-file "$DIR/access.env"
node apps/worker/tools/migrate-subscription-access.ts --provider d1 --env-file "$DIR/access.env"
```

核对机器数、入口数、含自建来源的订阅数、可补齐的绑定数 `planned` 和其中的暂停数 `paused`。同一份订阅的多条地址只占一个入口身份。按当前节点名称、协议、标签、地区和排除项重算选择，分组按当前有效成员并集判断。暂停的订阅也保留独立槽位。旧库的 `schema_ready=false` 和旧 Agent 尚未升级都符合预期。

| 检查结果 | 处理 |
| --- | --- |
| `insufficient_capacity`、`occupied_slot_out_of_range` | 按入口短编号核实容量。专用端口不足时先在原版本调整端口范围、防火墙或订阅选线，再重跑预检。不得退回共用密码 |
| `incomplete_node`、`missing_member_seed`、`required_selection_incomplete` | 检查机器配对、来源绑定、成员授权、节点配置同步和固定选线。先修复问题，再安排切换 |
| `unauthorized_or_disabled_inputs` | 已失去授权、停用分发或无有效凭证的输入不发新身份。`skipped_required_inputs` 是其中的必选项。逐项确认是否符合预期，恢复权限或来源后需复核并重新保存选线 |
| `existing_selection_changed` | 已有绑定记录的订阅不自动补发或恢复旧身份。通过订阅编辑流程复核变化再保存 |
| `encryption_not_configured`、`encrypted_data_unavailable` | 核对目标和原加密密钥，禁止生成新密钥覆盖旧配置 |

## 2. 在维护窗口切换

1. 先在隔离副本演练。按[备份与恢复](backup-and-recovery.md)保留可恢复的数据库、加密密钥和旧发布产物。预先准备与目标 Worker 同一构建的 Agent 安装包并验证摘要。
2. 冻结订阅、组、来源、节点和后台写入，暂停外部下载。停止新增代理连接，断开已有会话，让旧 Agent 在旧面板上完成尾量上报和队列确认，再停止旧进程。离线机器先隔离，无法排空的队列保留并单独核对。记录最后回执并做最终备份。
3. 应用目标数据库结构迁移。D1 至少到 0147，PostgreSQL 至少到 0106 并更新 Supabase RPC。结构迁移会推进所有受管入口所在机器的目标版本，包括没有有效订阅的机器，防止旧心跳被误当作新配置的确认。
4. 重跑上方预检。确认目标正确、`schema_ready=true`、`issues` 为空且跳过项符合预期后，在同一条命令末尾追加 `--apply`。工具重新计算授权和选线，按订阅及入口创建随机访问身份。PostgreSQL 使用串行化事务，D1 在单条插入语句中重验权限与版本。容量不足、写入冲突或约束失败时不保留部分绑定。
5. 重跑只读预检，应为 `planned=0`。如遇超时或回执丢失，先做这一步再决定是否重试。重复执行不轮换已有凭证，不改变订阅版本、链接、旧用量或成员密钥。工具不执行数据库结构回滚。
6. 按[部署流程](deployment.md)发布配套 Worker，保留维护限制。用已核验的配套 Agent 启动各机器，沿用原配对、证书和数据目录。此次涉及认证和上报协议切换，不能依赖仍在运行的旧 Agent 自动完成跨版本灰度。

## 3. 放行前验证

在预检命令末尾追加 `--verify`，此模式只读。返回码 0 表示当前模式通过，2 表示存在阻塞项，1 表示执行异常。只有验收模式要求已无待补绑定并且全部相关机器已确认。看 `agent_checks` 分别检查版本至少 0.1.2、90 秒内心跳、应用版本等于目标版本，以及有启用身份的非暂停入口所在机器内核运行。各原因可能重叠。

在维护范围内用旧地址刷新默认和命名订阅，检查暂停链接仍拒绝下载。用真实客户端验证新身份可用、旧身份与重连被拒绝、其他订阅未受影响，核对按成员汇总与按订阅明细没有重复记账。验收命令只检查数据库及心跳，无法证明旧会话已断开或网络可用。确认后恢复分发并通知客户端刷新。

**失败恢复**　保持维护限制。优先修复并重跑只读预检。若必须回退，隔离新节点、封存新回执和队列，核实切换后发生的撤权及写入。在隔离目标恢复匹配的数据库、RPC、Worker 和 Agent，补齐撤权后验证旧凭证不会复活。禁止仅切回旧 Worker、清空队列或直接覆盖已有新用量的数据库。
