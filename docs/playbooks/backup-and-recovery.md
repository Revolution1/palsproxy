# 备份与恢复 Playbook

用于本地 D1、远程部署、机器身份/用量队列及访问策略恢复。先确认故障层和目标；数据库可打开不代表密文可解密，也不代表恢复后仍拒绝旧凭证。

## 选择正确路径

| 目标 | 操作入口 | 关键边界 |
| --- | --- | --- |
| 本地 Wrangler/Miniflare D1 | [本地备份恢复](../local-backup.md) | 应用数据库文件，恢复到全新目标 |
| Cloudflare 远程 D1 | [部署](deployment.md) 与供应商对应恢复流程 | 本地 CLI 不能替代云端恢复，先确认可恢复点及影响 |
| Supabase HTTPS RPC / PostgreSQL | 本页“PostgreSQL基本备份恢复” | 原生工具只用于运维；恢复后重新安装固定RPC入口 |
| 单文件安装器的本机备份 | [中断与恢复](../self-hosting.md#中断与恢复) | 保留加密文件、独立摘要、备份密钥和原数据密钥，解包到隔离目录 |
| 云端任务的 R2 备份 | [站外恢复演练](#云备份站外恢复演练) | 确认密文和独立摘要对应同一次任务，先验证临时恢复 |
| 站内任务的流量和回执 | [独立升级 Worker](../self-hosting.md#异常与撤销) · [专用 Git 构建](../self-hosting.md#失败与复核) | 独立升级不会创建数据库备份。先核对实际流量，版本回退不能撤销数据库变更 |
| Agent 用量队列/身份 | [队列恢复](../local-backup.md#agent-用量队列恢复)、[Agent README](../../apps/agent/README.md) | 同一面板/机器绑定；停止写入后快照 |
| Owner 被登录策略锁出 | [访问恢复](../access-recovery.md) | 优先正式 Owner API；仅按授权的最后手段恢复策略 |

## 本地 D1

使用已有 CLI，实际参数和数据库定位按本地备份文档：

```sh
pnpm db:backup:local backup "$source_db" "$backup_dir"
pnpm db:backup:local restore "$backup_dir" "$restore_db"
```

先将变量指向已确认的应用数据库、新备份目录和全新恢复文件。检查 manifest、摘要、权限和完整性；不得覆盖现有目标。单独保管对应 `DATA_ENCRYPTION_KEY`，数据库备份不包含环境秘密。

旧快照恢复后先在新持久化根目录应用当前迁移，再启动当前代码；迁移与启动的 persist-to 必须相同。保留原数据库和快照直到验证结束。不能把本地恢复成功说成远程灾备已验收。

## PostgreSQL基本备份恢复

使用官方`pg_dump`/`pg_restore`，客户端主版本不低于服务端；本轮工具为18.7。只需一次逻辑备份与隔离恢复，不新增备份平台。数据库连接放私有`PGSERVICEFILE`/`PGPASSFILE`（0600），使用`sslmode=verify-full`和项目CA；不要把连接串或密码写在命令参数、日志或Git里。以下service名称须事先配置，目标必须是新建的空数据库，不能指向已有实例：

```sh
umask 077
PGSERVICE=palsproxy-source pg_dump --format=custom --no-owner --schema=palsproxy --file=backup.dump
shasum -a 256 backup.dump > backup.dump.sha256
PGSERVICE=palsproxy-restore pg_restore --exit-on-error --single-transaction --no-owner --dbname='service=palsproxy-restore' backup.dump
```

实际schema若不是`palsproxy`，替换为部署时的准确名称。schema备份包含业务表、函数和迁移ledger，不包含public固定RPC入口、平台角色、项目Secrets或应用发布包。目标Supabase项目须已具备平台角色；按[数据库部署](../database-deployment.md)使用迁移工具校验ledger并重新安装固定RPC函数，RPC名称和Worker配置须一致，不手工开放schema全部函数。

单独安全备份匹配的`DATA_ENCRYPTION_KEY`、ACME账户材料和部署配置；恢复时使用原密钥，否则数据库可读也不能解密原订阅/节点凭据。先保持目标Worker/Cron/Agent写入关闭，在隔离环境核验以下恢复流程后再决定切换。若需要恢复到同一数据库，必须先暂停全部写入并明确原schema保留方案；以上命令不授权覆盖、删库或接管已有schema。

## 云备份站外恢复演练

适用于[无仓库云端任务](../self-hosting.md#云端备份与迁移)生成的恢复点。仅验证可恢复性，不向原库或其他业务库写入。原站不可访问时也能执行。

1. 从私有桶下载 `site-upgrades/<编号>.bin`。核对任务产生的文件名和独立保存的 SHA-256。把密文放到权限 0700 的新目录，文件名保持 `<编号>.bin`。在同目录的 `<编号>.bin.sha256` 只放记录中的摘要，在 `backup.key` 放对应密钥。文件权限均为 0600。禁止用刚下载的文件现算摘要充当原始记录。
2. 在可信环境中使用此前已核验的安装器、tar、pg_restore、Docker 和锁定镜像。执行 `node installer.mjs rehearse "$DIR" "$FILE"`，其中 `FILE` 为不含路径的密文文件名。工具核对摘要和认证标签，恢复业务 schema 和固定 RPC，按最小权限重新授权，用服务角色读取实例及有效所有者，逐项比对迁移账本。演练只用临时目录和断网容器，正常退出时清理。若进程被强制终止，销毁该临时环境。
3. 要取得明文材料，在受控目录执行 `node installer.mjs unpack "$DIR" "$FILE"`。这会保留 `<编号>.bin.restore/` 下的 `schema.dump`、`metadata.json` 和明文归档。只对新的隔离库按上面的 PostgreSQL 流程恢复，检查原始 RPC 定义、权限和匹配版本。演练不包含真实数据密钥，不能证明解密、原订阅、登录或节点均可用。验证后妥善销毁明文。

## 恢复验证与切换

在隔离目标验证正式登录、来源解密、固定模板/脚本版本、原订阅下载；原已撤销 Key、已注销会话及已重置链接必须仍被拒绝。若恢复早于撤销时点，先补齐后续撤销与业务变化，不能直接开放旧快照。

核对当前迁移、外键和实际受支持的完整性检查。D1 接口不支持的 PRAGMA 不通过放宽权限绕过；本地临时恢复文件可按验证记录用 SQLite 只读检查。正式切换前停止旧实例写入并明确回退位置；未经授权不删除旧数据。

## Agent 与访问恢复

Agent 正常停止后用 `backup-usage` 保存一致队列，连同同机器身份、配置、证书和私钥分别安全保管。恢复后保留原 batch ID/epoch 与累计值，验证服务端去重和待发队列清空；不可将另一机器身份塞入队列。过期批次和采样缺口如实记录，不伪造补量。

登录锁出先检查部署认证开关、配置 revision 与有效 Owner。只有 [访问恢复文档](../access-recovery.md) 指定的已授权数据库级策略恢复可用；不得创建新 Owner、重写绑定、降低 epoch 或注入会话。该流程会废止旧会话，须明确影响并进行实际登录验证。

收尾记录恢复点、目标、摘要、保留/丢失区间、验证与撤销补齐情况；敏感备份保持私有，不进入 Git。清理需要确认归属、备份可读和回退仍可用，不能顺手删除生产备份。
