# Restls 本地测试入口

本目录只用于可选的原生协议集成验收，不是产品 Rust 模块。协议复用 [3andne/restls](https://github.com/3andne/restls) 固定提交 `d3d7c87ec2a52992b4fcca293d5854a90bae058a`；入口由其 `src/main.rs` 改编，保留原 BSD-3-Clause 告知于 LICENSE。原始源码/锁文件、入口及本次实际测试二进制摘要见 provenance.json。

官方 CLI 将握手目标固定在 443，本机非特权用户无法绑定该端口。本入口只把该连接目标换为 `127.0.0.1` 的指定高端口，仍使用未修改的官方协议、认证和转发代码，不修改系统策略或 hosts，也不关闭 TLS 验证。入口要求 `-s 127.0.0.1` 和 `PALSPROXY_TEST_HANDSHAKE_PORT>=1024`，不能选择其他握手主机。

复现时，在被 Git 忽略的 references/restls 中检出上述提交，将 server.rs 复制到该上游的 src/bin/palsproxy-test-server.rs，然后在上游目录执行：

```sh
cargo build --release --locked --bin palsproxy-test-server
```

不改 Cargo.lock。将产物绝对路径设置为 PALSPROXY_RESTLS_SERVER_BIN，再运行 apps/worker/test/integration/ss-auth-plugin-client.ts；同时提供已验证的 PALSPROXY_MIHOMO_BIN 和 PALSPROXY_SING_BOX_BIN。测试会传入本地 TLS 目标端口，生成隔离证书并清理进程。入口产物不进入站点静态资源或 Agent 分发包。

换主机/编译器后，应重新记录本机二进制摘要；不要求不同构建机得到逐字节相同产物。产品依赖告知仍单独维护，不能用该测试工具的 Rust 版本替代预编译 libvips 的实际 Rust 标准库来源。
