# Supabase连接预检

2026-11-12；用户提供本地私密连接配置后进行只读验证。无远端建表、迁移、业务数据写入或站点切换；当前产品后端仍仅D1。

连接配置位于Git忽略的work/secrets/supabase.env，权限0600；不记录连接串、密码、用户名、项目引用或主机。Transaction pooler端口格式有效，密码占位符已替换。官方npm注册表核对pg稳定版8.23.1，驱动仅安装在临时目录，不增加项目依赖或长期服务。

第一次严格TLS验证得到SELF_SIGNED_CERT_IN_CHAIN，未关闭校验、未使用未认证的连接发送数据库密码。根据Supabase官方控制台源码apps/studio/hooks/custom-content/custom-content.json确认公开CA地址：https://supabase-downloads.s3-ap-southeast-1.amazonaws.com/prod/ssl/prod-ca-2021.crt。证书保存至work/secrets/supabase-ca.crt，权限0600，SHA256为807025AD50D4ED219D2C9C7D299C004F824EB00CF7F65AFEF607D07B72E6CAFA，有效期2021-04-28至2031-04-26。GitHub/公开CA下载使用已允许的本地代理，数据库连接独立直连，不通过该HTTP代理发送凭据。

配置该官方CA后，以rejectUnauthorized=true验证证书链及主机，连接成功。只读事务中设置8秒statement_timeout，查询版本、public表计数、数据库大小和当前backend的pg_stat_ssl，最后ROLLBACK并关闭连接：

- PostgreSQL server_version_num=170011（17.11）。
- public表计数0，仅证明public下暂无普通表，不推断所有schema为空或数据库为项目专用。
- pg_database_size=12014195字节，约12.0MB。
- 客户端到Transaction pooler：TLS开启且证书认证通过。
- pooler到当前数据库backend：pg_stat_ssl.ssl=false；不能把前一段TLS成功称为整条链路加密。

后续需要部署者在Database Settings的SSL Configuration开启Enforce SSL on incoming connections，再复验pooler后端TLS。该设置由Supabase控制面管理，当前只提供数据库连接凭据，没有Management API权限，不修改postgres底层配置来绕过控制面。官方说明该设置作用于两段连接，并会导致数据库短暂重启，须由部署者操作；不因只读连通就宣称可以启动实际业务。

官方依据：[SSL enforcement](https://supabase.com/docs/guides/platform/ssl-enforcement)、[官方控制台证书配置](https://github.com/supabase/supabase/blob/master/apps/studio/hooks/custom-content/custom-content.json)。脱敏证据：work/site-dns/supabase-preflight/result.json。此次只有连接预检，没有运行产品完整回归；PostgreSQL迁移、应用适配与生命周期验收仍未完成。

## 2026-11-13复验（当前状态）

用户确认已开启SSL enforcement，沿用相同私密配置与官方CA严格验证后重新执行只读预检。客户端到Transaction pooler的TLS与证书验证均通过，当前数据库backend的pg_stat_ssl.ssl=true，确认pooler到数据库这一段也已使用TLS。数据库可用，PostgreSQL17.11、public普通表0、pg_database_size仍12014195字节。只读事务结束ROLLBACK并关闭连接，没有建表、写入业务数据或切换站点。

脱敏证据：work/site-dns/supabase-preflight/result-2026-11-13.json。此前SSL设置阻塞已解除；PostgreSQL产品适配、迁移、权限/计量/清理与Trojan生命周期验收仍待实现，不能以连接成功宣称产品已支持Supabase。此次仅预检及文档更新，不重复应用完整回归。
