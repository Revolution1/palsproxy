# A5 证书 TXT 提供商适配

## 实现和边界

CloudflareDNS 继续使用官方 tree-shakable SDK、固定 endpoint、显式凭证、禁止跳转、预算与无隐式重试。新增 certificateTXTSnapshot/recoverCertificateTXT/createCertificateTXT/deleteCertificateTXT；域名只能从现有授权 server_name 派生精确 _acme-challenge 名称，不能扩展普通 records/submit 的名字范围。

复用完整分页与祖先委派检查，不重做 HTTP 客户端。certificate-txt 领域模块负责精确 TXT 名称/摘要、独立 ACME 操作标记和只读核对。允许保留同名其他 TXT 值；同值无标记、重复标记、CNAME/委派冲突阻断，不能接管外部记录。仅接受摘要原样或单层引号形式，不拼接或宽松解码任意 TXT。

创建只提交一次 SDK batch。清理先重新读取完整记录，再比对原 ID、值、TTL、元数据指纹和操作标记，批次仅包含原 ID；原 ID 已消失时返回 absent，不删除替代 ID。错误成功回执、丢失响应都保留 outcome_unknown，不自动重发。

Cloudflare API 没有 compare-and-delete，读取和删除之间仍存在外部修改竞态；精确 ID 与临近读取不能被宣称为提供商原子条件删除。调用方仍须持久领取任务、核对当前成员/DNS 授权、刷新 CA 证据并保存原记录身份。当前只是提供商适配器，尚未接持久 TXT 操作状态机、公共传播检测、挑战提交或最终签发。

## 验证

- 提供商适配定向 14/14 通过，保留原 A/AAAA 行为，新增 TXT 共存、精确清理、替代 ID 不删除、元数据/标记/内容变化阻断、外部同值/别名/委派/重复标记阻断与丢响应不重试。
- Workers 原生运行时 SDK TXT 创建→读取→清理→重查用例已通过；pnpm check、pnpm build 通过，完整 pnpm test 504/504 通过（366683 ms）。日志 /tmp/palsproxy-certificate-txt-{check,build,full}.log，结束后补结果。
- 前一轮完整回归 499/499 通过。无真实提供商操作，无预览数据库迁移、页面变更或新增截图验收声明。
