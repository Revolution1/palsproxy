# 本地 D1 备份与恢复

先按 [备份与恢复 Playbook](playbooks/backup-and-recovery.md) 确认目标类型、验证和切换范围；下文保留正式 CLI 参数及已验证证据。

备份命令使用 SQLite 一致性快照，支持本地 D1 的 WAL 数据库。输出目录包含 database.sqlite 和 manifest.json，记录时间与 SHA-256。目录权限为 0700，文件权限为 0600。备份前后检查数据库完整性与外键关系。

## 创建快照

先定位独立本地预览的应用数据库。

```sh
rg --files --hidden /tmp/palsproxy-auth-browser/v3/d1 -g '*.sqlite' -g '!metadata.sqlite'
```

有多个结果时按对应的实例配置选择数据库。命令会检查 instance_state 表。指定一个全新的备份目录，其父目录应已存在。

```sh
source_db="/absolute/path/to/application.sqlite"
backup_dir="/absolute/path/to/new-backup-directory"
pnpm db:backup:local backup "$source_db" "$backup_dir"
```

成功输出 JSON，operation 为 backup，status 为 complete。已有备份目录返回 backup_target_exists。快照保留业务数据、触发器、不可变版本、授权和撤销记录。连接凭证的数据库密文原样保留。备份目录仍包含成员资料等私人信息，应保存在受控位置。

## 恢复到新实例目录

保持相同 Wrangler 配置及 D1 database_id。以新的 --persist-to 根目录为目标，保留源数据库在原持久化根目录下的相对路径，例如 v3/d1/miniflare-D1DatabaseObject 下的文件名。先创建目标父目录，再指定一个尚不存在的数据库文件。

```sh
restore_db="/absolute/path/to/new-persist-root/v3/d1/miniflare-D1DatabaseObject/application.sqlite"
pnpm db:backup:local restore "$backup_dir" "$restore_db"
```

restore 会先验证 manifest 和快照校验值，再创建新数据库并检查完整性。目标文件已存在时拒绝写入。使用相同的 DATA_ENCRYPTION_KEY 和认证配置启动恢复实例，--persist-to 指向新的根目录。加密密钥需通过原有秘密管理方式单独保管，数据库备份不包含部署环境变量。

恢复旧版本快照后，先在新目录应用当前版本迁移，再启动当前代码。从 apps/worker 目录执行以下命令，配置文件与 database_id 使用原实例对应值，restore_root 为目标持久化根目录。

```sh
restore_root="/absolute/path/to/new-persist-root"
pnpm exec wrangler d1 migrations apply DB --config wrangler.local.jsonc --local --persist-to "$restore_root"
```

核对命令输出的数据库与迁移结果后，启动预览时也显式传入同一个 --persist-to。迁移前保留原备份；发生失败时从错误对应迁移继续核对。

恢复后验证登录、来源读取、编排版本读取和有效订阅下载，再检查备份前已撤销的 Key、会话和链接被拒绝。准备切换人工预览时先停掉旧实例，再启动恢复实例，避免相同端口冲突。

快照代表备份时点的数据。恢复较早快照时，需要补齐该时点之后的数据和撤销操作，再开放恢复实例。Agent 的本地耐久队列、身份状态与外部证书应按 Agent 的独立恢复流程处理。

## 已验证范围

自动化测试通过正式 CLI 将运行中的临时 D1 备份，再恢复到另一持久化目录。恢复实例能够解密来源和固定模板并生成订阅，同时拒绝快照内已撤销的 API Key、已注销会话及已重置链接。测试还检查文件权限、重复目标拒绝、连接密码保持密文和校验值不匹配时拒绝恢复。失败路径额外验证已有目录与目标内容保留、非应用数据库拒绝、创建失败的备份目录和恢复目标清理，以及校验值匹配时仍核对数据库身份。

该流程适用于本地 Miniflare/Wrangler 持久化数据库。云端 D1 运维使用对应服务的备份恢复流程。

## Agent 用量队列恢复

Agent 提供 backup-usage 命令。先正常停止 managed 进程，保留其最后一次用量落盘，然后在权限为 0700 的备份目录中生成一个新的文件。

```sh
export PALSPROXY_PANEL_ORIGIN="https://panel.example.com"
palsproxy-agent backup-usage --config /absolute/path/managed.json --output /absolute/path/private-backup/usage.db
```

本地回环 HTTP 测试实例可加 --allow-local-http。命令沿用 managed 配置及身份文件，校验面板地址与机器 ID 形成的队列绑定。源数据库必须已存在，目标文件必须全新。输出文件为 0600，使用 bbolt 只读事务生成一致快照，随后同步文件和父目录。

运维备份同时保管 managed.json、identity_dir 中的 identity.json，以及 certificate_dir 对应的证书、私钥和 CA 文件。身份、证书和队列应归属于同一机器。队列快照保存待发送批次和缺口记录，恢复所需的机器认证来自身份文件。

恢复时停止原进程，将备份的 usage.db 放进新的空私有目录，设置文件为 0600、目录为 0700，在 managed.json 中将 usage_dir 指向此目录。保留原面板、机器 ID、身份和证书配置，启动 managed 后先确认面板接受其心跳与配置同步。服务端已撤销的机器凭证需按重新配对流程处理。

恢复队列会使用原 batch ID、epoch、采样时间和累计值继续发送。服务端对已确认批次去重。超过接收时间窗口的批次会按永久拒绝处理，应检查对应缺口并由运维处置。快照之后的采样及未落盘尾部仍需单独核对。

恢复联调已将包含待发批次的快照重新打开，在原队列成功发送后重放该批次。真实 Worker 最终仅有一个批次和一份流量增量，上传累计值 9007199254740993、下载值 42 保持精确。另有测试覆盖不同机器绑定拒绝、缺口保留、文件权限和目标覆盖拒绝。

### 2026-11-06 本地命令复核

当前正式CLI备份恢复及失败边界2/2通过。真实Wrangler CLI在全新独立persist目录应用111项迁移，迁移记录数111，外键检查为空；重复执行返回无待应用项。日志为 /tmp/palsproxy-delivery-backup-final.log、/tmp/palsproxy-delivery-migrations.log、/tmp/palsproxy-delivery-migration-check.log 与 /tmp/palsproxy-delivery-migration-repeat.log。已有历史节点和协议约束升级的保留证明见 node-config-service.test.ts；不同历史版本恢复仍应按其迁移记录核对。


### 2026-11-08 当前122项迁移与新资源复核

正式CLI备份/恢复专项2/2通过（/tmp/palsproxy-current-backup-restore.log，7259ms），类型检查通过。正例现覆盖固定模板、SS独立ShadowTLS插件密码以及Surge订阅目标/原链接：快照与manifest不含合成明文密码；恢复实例能解密生成原插件类型/版本及独立密码，节点设置仍只返回配置标记、不回显凭证；Surge原链接恢复后输出原配置且不混入其他来源秘密。原已撤销Key、已注销会话、已重置链接继续拒绝，原覆盖拒绝、权限与篡改检查保留。它证明当前资源恢复，不代表Surge原生连接。

另以正式Wrangler 4.155.0 CLI在全新/tmp/palsproxy-current-migrations.*持久化目录应用当前122项迁移，覆盖至0122_surge_subscription_target.sql。迁移记录122、外键检查无结果；再次应用明确无待执行迁移。D1命令接口拒绝直接执行PRAGMA integrity_check（SQLITE_AUTH），保留首次日志/tmp/palsproxy-current-migrations-check.log；迁移计数/外键改用支持的命令，完整性改由Node SQLite只读打开该临时应用文件验证，结果ok。没有放宽D1授权或修改工具实现。

证据：/tmp/palsproxy-current-migrations-apply.log、/tmp/palsproxy-current-migrations-check-final.log、/tmp/palsproxy-current-migrations-integrity.log、/tmp/palsproxy-current-migrations-repeat.log、/tmp/palsproxy-current-backup-types.log。用户8788现有实例及真实来源未读写；临时恢复夹具自动清理。111项为前次历史验证，不再作为当前迁移总数。云端D1恢复与部署环境秘密保管仍按部署流程单独验收。
