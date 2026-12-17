# 第三方依赖与交付告知

## 当前清单

PalsProxy 原创代码和文档采用 [MIT 许可证](../LICENSE)。第三方组件沿用各自许可，分发范围见 [NOTICE.md](../NOTICE.md)。

标准 Agent 可执行文件包含 SagerNet、Mieru 等 GPL 组件，整体按 [GPL-3.0-or-later](../apps/agent/COPYING) 分发。源码包和二进制包中的 LICENSE 对应原创部分，COPYING 提供 GPL 全文。网页和 Worker 使用由 Mieru v3.39.0 生成的[共享描述文件](../packages/contracts/src/generated/README.md)，其[原始许可](../packages/contracts/src/generated/mieru-pattern-LICENSE)随网页告知一同提供。发布含 GPL 组件的构建时请同时提供对应版本源码。

当前清单覆盖开发和构建依赖，记录 371 个版本与 576 份去重文本，包级告知缺失 0 个。macOS arm64 的 `@img/sharp-libvips-darwin-arm64@1.3.4` 仍为部分归因。该原生构建工具不随 Linux Agent 或网页分发。清单不能代替具体产物和第三方权利核对。

完整构建提供网页 `/licenses.txt`、含告知的 Agent 二进制归档、同版本 `palsproxy-agent-source.tar.gz` 和 SHA256SUMS。源码包内含本地补丁、vendor 和独立编译脚本。镜像分发必须保留每个版本的源码。业务 Skill 归档包含项目许可及声明。重建清单请使用与清单一致的 macOS arm64 环境和 go.mod 指定的工具链，其他平台安装的可选原生依赖会不同。

- [版本、构建范围、输入指纹和缺口](third-party/manifest.json)
- [可阅读的逐包告知索引](third-party/NOTICE.txt)
- [上游发布提交、下载地址和文件校验值](third-party-sources/sources.json)
- [Agent 本地依赖补丁及来源](../apps/agent/third_party/LOCAL-PATCHES.md)

订阅输出格式使用的客户端图标来自 Sub-Store Front-End，随网页交付[来源与文件名对照](../apps/web/public/client-icons/NOTICE.txt)及[上游许可](../apps/web/public/client-icons/LICENSE.txt)，单独列于包清单之外。

## 生成与核对

```sh
pnpm licenses:export
pnpm licenses:check
```

命令使用当前安装的 pnpm 依赖图与 Go 工具链，正常生成及核对均离线进行。需要先完成锁定依赖安装，且 Go 模块缓存已备齐。pnpm 会读取本机安装索引数据库。

`licenses:export` 先完整生成临时目录，再替换带生成器标识的旧目录。替换失败时恢复旧目录。`licenses:check` 重新解析依赖并逐一比较清单、告知索引和原文哈希；输入变化、文件损坏或缺少原文会明确失败。输出目录由命令维护，人工补充来源应更新 `docs/third-party-sources/sources.json` 及相应原文后重新生成。

输入指纹覆盖工作区各 package.json、pnpm 锁文件/工作区设置、Go 模块与校验文件、本地替换依赖随源码包分发的 Git 跟踪文件、补丁说明、生成器和固定的上游原文。

## 覆盖范围

JavaScript 部分保守包含当前主机已安装的整个工作区，包括开发和构建依赖。字体等构建期输入也在其中。发布时应按实际产物核对分发范围，并在对应构建主机重新生成清单。

Agent 部分通过 `go list -deps` 解析 `cmd/palsproxy-agent` 的 Linux amd64、Linux arm64（CGO关闭）及macOS ARM64（CGO开启）构建图，与当前三个实际产物的元数据一致。清单schema_version为2，scope.agent.cgo_enabled_by_target逐目标记录，不能把Linux覆盖推断成macOS覆盖。每个模块保存实际采用的版本和目标平台；本地 replace 保存仓库内源码位置和源码树摘要。另保留当前 Go 工具链标准库许可及 vendor 告知。此处记录依赖解析证据，目标二进制构建和真实运行验收分别维护。

包声明的许可证标识按原样记录。Go 模块通过原文保留许可信息，未自动猜测 SPDX 分类。上游补充记录绑定具体包版本和提交，后续升级需要重新核对。

## sharp 预编译包的许可与版权告知（2026-12-16）

按 npm 发布包的 SHA-512 和文件树分别核对 `@img/sharp-libvips-darwin-arm64` 的 [1.3.1 原始告知](third-party/licenses/47083f1ae7e990f74a56f576bcb8434051cb84ed1982fa57932720869e5147fe.txt) 与 [1.3.4 原始告知](third-party/licenses/5dd6d3c034f925604681d49b7bedc71bd08dcf3d0cfc6d16b9f0569497d700dc.txt)。两份 README 各自保留，含不同的 Cairo 条目。两个版本均声明 `LGPL-3.0-or-later`，分别关联 GNU 发布的 [LGPL v3](https://www.gnu.org/licenses/lgpl-3.0.txt) 和 [GPL v3](https://www.gnu.org/licenses/gpl-3.0.txt) 全文。仓库根目录构建脚本的许可不作替代。

| 版本 | 原生库原文 | 目标 Rust 图中已有完整告知 | 另附发布声明与标准全文 | 两类合计 |
| --- | --- | --- | --- | --- |
| 1.3.1 | 28/28 | 162 | 5 | 167/167 |
| 1.3.4 | 28/28 | 161 | 4 | 165/165 |

[原生来源索引](third-party-sources/sharp-native-provenance.json)保留每个声明的精确归档路径、摘要和标准文本来源。两个锁文件合计 576 个不同版本，568 个已有原文。其余 8 个均按锁文件校验发布包并保存原始 Cargo.toml，其中 5 个进入目标构建图，另外 3 个是 difflib 和两个 Windows 目标包。同步保留 mac 的 README 和 Windows 包的源码版权头。标准文本采用 [SPDX 的 MIT 原文](https://github.com/spdx/license-list-data/blob/v3.26.0/text/MIT.txt) 和 [ASF 的 Apache 2.0 原文](https://www.apache.org/licenses/LICENSE-2.0.txt)，按各包声明分别关联。

`missing_notice_files` 统计缺少包级告知的依赖。`pending_required_crate_originals` 仍列出没有随版本发布独立许可全文的目标依赖。MIT 模板中的年份与版权人占位符保持原样，不从作者字段推断。精确二进制链接集合、剩余版权归因和项目分发许可仍须分别核对。下方日期记录保留当时的计数与校验结果。
