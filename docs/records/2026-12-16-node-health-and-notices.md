# 入口健康面板与预编译包告知

2026-12-16，基于 7eec486 在本地验证。使用实际 SPA 构建、隔离 Worker 和 D1 测试账号。未修改生产资源、健康判断、数据库结构或依赖版本。

## 入口概览

[1440 改前](assets/2026-12-16-node-health/before-1440.png) · [1440 改后](assets/2026-12-16-node-health/after-1440.png) · [英文移动端](assets/2026-12-16-node-health/node-health-en.png)

同一组心跳数据下，采样时间移至层标题行，状态紧跟层名。绿色勾仅表示已有上报。公网监听、协议认证和代理出口仍标为灰色未验证，顶部蓝色说明公网可用性尚未确认。刷新读已有证据，不触发外部探测。模拟 503 时不保留旧结论，重试后可恢复并进入连接与证书页。

补充已加载证书和已设置预期地址但无解析结果的场景，核对四项已上报、一项未知、三项未验证。中文 [1512](assets/2026-12-16-node-health/desktop-zh-CN-1512.png)、1280、[1024](assets/2026-12-16-node-health/desktop-zh-CN-1024.png) 下均高 468 CSS 像素。英文 1512、[1280](assets/2026-12-16-node-health/desktop-en-1280.png) 下高 468，1024 下约 556。六个视口均无页面横向溢出。

- [代理进程失败](assets/2026-12-16-node-health/health-zh-CN-failed.png)时，红色摘要与徽标指向失败层。证书同时未知时优先突出「检查服务器接入」。
- [证书仍沿用旧版](assets/2026-12-16-node-health/health-zh-CN-warning.png)时，琥珀色提示与「域名与证书」对应。测试通过下一次心跳追加新指纹，刷新后验证警告消失。原测试直接更新的 machine_presence 表已由 0132 迁移移除。
- [证据过期](assets/2026-12-16-node-health/health-zh-CN-expired.png)时，旧的已上报和失败转为过期，突出刷新，未验证保持原状。

## 依赖告知

[清单说明和原文链接](../dependency-notices.md) · [告知索引](../third-party/NOTICE.txt) · [来源与构建图](../third-party-sources/sharp-native-provenance.json)

重新取得两个锁定版本的 npm 原包，按 SHA-512 核对并逐文件比对 1.3.1 的 7 个文件和 1.3.4 的 6 个文件。分别保存各包 README，关联 GNU LGPL v3 与 GPL v3。每版核对 28 个原生库的告知、对应 Rust 标准库、版权材料和目标构建图。

按原锁文件 SHA-256 核对 8 个未附完整许可文件的 crate。目标图中 1.3.1 涉及 block 0.1.6、mac 0.1.1、malloc_buf 0.0.6、objc-foundation 0.1.1、objc_id 0.1.1，1.3.4 不含 mac。保留这些发布版本的原始声明和分列的标准许可文本。没有补造作者授权、版权年份或声称已验证最小链接集合。

`pnpm licenses:export`、`pnpm licenses:check` 均报告 326 个依赖版本、541 份去重文本、0 项缺少包级告知。两个二进制归因仍标为 partial 并输出提示。用临时副本分别移除 GNU 条款、block 配套全文、原生库告知，或将 complete 强改为 true，四种情况均被拒绝。最终构建中 Linux amd64 和 arm64 的 Agent 压缩包各含 545 个 third-party 文件，均与生成目录逐字节一致。

## 验证结果

`pnpm check`、`pnpm build` 通过。源码和文档通过空白检查。上游原文中的行尾空格与末尾空行按原样保留，暂存内容按文件名中的 SHA-256 校验。本批一次 `pnpm test` 共 1025 项，1022 通过，0 失败。跳过自动域名浏览器场景及 sing-box、Mihomo 外部客户端检查。另跑健康面板、双语证书恢复和双语桌面截图共 5 项，均通过。
