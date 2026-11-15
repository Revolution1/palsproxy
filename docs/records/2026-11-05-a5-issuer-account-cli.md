# A5 签发账户命令入口

新增 issuer-account init/status/terms/register/recover，与普通 managed/enroll 分离。固定 staging，不接受任意 CA 地址；panel origin 和稳定 issuer UUID 仅作本地绑定，未接面板身份认证或派发。帮助/version 列出命令，参数错误不回显输入值。所有网络动作使用父信号上下文及 30 秒总预算。

只有 init 可以新建密钥库。LoadAccountStore 用已有库与只读事务检查身份，status 不创建库也不改变数据库字节；terms 只读取条款，注册须显式传入原样接受的 URL，并重新读取当前条款。RegisterOnce/Recover 继续复用上一阶段账户逻辑。失败返回固定提示，未知结果/输出失败保留原状态，不隐式注册或换密钥；普通成员无法调用一个新 API 来使用这些操作。

发现并修正私钥库边界：bbolt 可初始化零长度文件，不能把已存在但被截断的库当成全新密钥库。共享 privatedb 现在拒绝已有空文件；OpenExisting 还拒绝缺失文件。此保护同时作用于账户和原 CSR 库；没有修改旧数据格式。

验证分层：命令测试使用真实本地库检查初始化/重读/同身份重试/不同身份拒绝/缺失库零创建/状态字节不变/空文件不修复；网络动作分发以窄 store 接口检查显式条款、超时、关闭句柄与脱敏，CA 协议本身由 acmeissuer 的真实库+本地 TLS 测试覆盖。另构建真实二进制，分别启动 init/status/help 进程，确认相同公开指纹和数据库字节、0600 权限；测试临时私钥目录已清理。该真实进程验证未联系外部 CA。

文档命令与用途已加入 apps/agent/README.md。仍待：执行器服务认证与配置、Worker 派发、DNS TXT 生命周期、实际签发/部署/续期及页面完整验收。账户维护 CLI 不等于上述功能完成。无 UI 改动，未生成冒充新页面验收的截图，整体计划继续。

最终验证：Go 全包与 CLI/acmeissuer/certrequest/privatedb race 通过；pnpm check、pnpm build 通过；完整 pnpm test 483/483 通过，0 失败/跳过，356120ms。真实 CLI 进程验证通过。日志：/tmp/palsproxy-issuer-cli-go.log、/tmp/palsproxy-issuer-cli-race.log、/tmp/palsproxy-issuer-cli-check.log、/tmp/palsproxy-issuer-cli-build.log、/tmp/palsproxy-issuer-cli-tests.log、/tmp/palsproxy-issuer-cli-process.log。
