# Agent 内核依赖

用量持久队列采用 [etcd-io/bbolt](https://github.com/etcd-io/bbolt/tree/v1.5.0) v1.5.0，MIT 原许可证保留于 bbolt-LICENSE。使用默认同步提交和进程锁，不开启 NoSync。

当前内核适配使用官方 [XTLS/Xray-core](https://github.com/XTLS/Xray-core/tree/v1.260327.0) v1.260327.0，原许可证为 MPL-2.0，保留于 Xray-core-LICENSE。Xray、sing、sing-shadowsocks与sing-anytls的固定来源及本地修复见[本地补丁](LOCAL-PATCHES.md)，源码和原许可证保存在本目录，go.mod通过本地replace使用。未引入Xboard-Node代码。原模块校验值保留于go.sum，修改文件另记录SHA-256；传递依赖以 go.mod/go.sum 和各模块原始许可证为准，发布打包时仍需生成完整依赖许可清单。

internal/core 是本项目独立编写的适配层。固定版本 Trojan JSON 使用 clients；最新在线文档的 users 字段不可直接套用。每个成员使用独立 password 和不含邮箱的内部 ID，开启上下行计数；关闭访问/错误内容日志，不记录访问目标。各协议当前实测组合由 [客户端兼容矩阵](../../../docs/client-compatibility.md) 维护。

本地 CSR 请求复用 bbolt v1.5.0 保存独立密钥库，标准 crypto/x509 生成/验证请求，已有 golang.org/x/net v0.52.0 的 idna 规范化 DNS 名称（由传递依赖改为直接使用，版本未变）。ACME 协议客户端复用 golang.org/x/crypto/acme；应用层另行管理订单身份、授权与持久回执。

SOCKS5 封包/握手、UoT 和双向拷贝使用 [sagernet/sing](https://github.com/SagerNet/sing/tree/v0.8.2) v0.8.2，原许可证为 GPL-3.0-or-later，保留于 sing-LICENSE。AnyTLS 认证、多路会话与 padding 使用 [anytls/sing-anytls](https://github.com/anytls/sing-anytls/tree/v0.0.11) v0.0.11，原许可证为 GPL-3.0-or-later，保留于 sing-anytls-LICENSE。版本与校验值由 go.mod/go.sum 固定。

以上记录直接协议依赖的来源和原许可证。完整发布仍需汇总实际产物的全部直接/传递依赖、版权告知与源码交付要求，并核对项目发布许可证。

Hysteria2 与 TUIC 使用 sagernet/sing-quic v0.6.5，GPL-3.0-or-later 原许可证保留于 sing-quic-LICENSE。适配层复用账户用量、撤权与证书校验逻辑。
