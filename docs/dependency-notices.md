# 第三方依赖与交付告知

## 当前清单

当前登记 327 个依赖版本，其中 npm 276 个、Go 模块 50 个、Go 标准库及其 vendor 告知 1 组。521 份原始许可/版权文本按 SHA-256 去重保存。安装包缺少的许可原文已按固定上游提交、发布标签或经文件哈希验证的同源代码补齐来源记录。另有 2 个预编译包的完整嵌入告知仍待签收，生成及校验命令都会以非零状态报告。

- [版本、构建范围、输入指纹和缺口](third-party/manifest.json)
- [可阅读的逐包告知索引](third-party/NOTICE.txt)
- [上游发布提交、下载地址和文件校验值](third-party-sources/sources.json)
- [Agent 本地依赖补丁及来源](../apps/agent/third_party/LOCAL-PATCHES.md)

## 生成与核对

```sh
pnpm licenses:export
pnpm licenses:check
```

命令使用当前安装的 pnpm 依赖图与 Go 工具链，正常生成及核对均离线进行。需要先完成锁定依赖安装，且 Go 模块缓存已备齐。pnpm 会读取本机安装索引数据库。

`licenses:export` 先完整生成临时目录，再替换带生成器标识的旧目录。替换失败时恢复旧目录。`licenses:check` 重新解析依赖并逐一比较清单、告知索引和原文哈希；输入变化、文件损坏或缺少原文会明确失败。输出目录由命令维护，人工补充来源应更新 `docs/third-party-sources/sources.json` 及相应原文后重新生成。

输入指纹覆盖工作区各 package.json、pnpm 锁文件/工作区设置、Go 模块与校验文件、本地替换依赖的源码树、补丁说明、生成器和固定的上游原文。

## 覆盖范围

JavaScript 部分保守包含当前主机已安装的整个工作区，包括开发和构建依赖。字体等构建期输入也在其中。发布时应按实际产物核对分发范围，并在对应构建主机重新生成清单。

Agent 部分通过 `go list -deps` 解析 `cmd/palsproxy-agent` 的 Linux amd64、Linux arm64（CGO关闭）及macOS ARM64（CGO开启）构建图，与当前三个实际产物的元数据一致。清单schema_version为2，scope.agent.cgo_enabled_by_target逐目标记录，不能把Linux覆盖推断成macOS覆盖。每个模块保存实际采用的版本和目标平台；本地 replace 保存仓库内源码位置和源码树摘要。另保留当前 Go 工具链标准库许可及 vendor 告知。此处记录依赖解析证据，目标二进制构建和真实运行验收分别维护。

包声明的许可证标识按原样记录。Go 模块通过原文保留许可信息，未自动猜测 SPDX 分类。上游补充记录绑定具体包版本和提交，后续升级需要重新核对。预编译原生库中的嵌入依赖、项目发布许可证、最终产物的源码与版权告知交付仍需逐项确认。

## 当前待补原文

2026-11-13：工具链采用官方核对的最新稳定Wrangler4.161.0、Go1.27.4。Wrangler传递依赖Miniflare5.20261110.2-beta为显式工具链例外，产品直接Miniflare仍稳定4系列。四个新增CLI/模拟器/workerd版本按准确registry integrity和官方发布提交补齐顶层原文；Miniflare缺npm gitHead时通过官方精确版本标签解析提交。workerd平台包使用同版本主包的发布提交，不能据此声称原生二进制全部嵌入依赖已审计。生成及检查仍报告下面两个既有sharp缺口，非零状态不改成通过。

| 依赖版本 | 已有证据 | 待补内容 |
| --- | --- | --- |
| `@img/sharp-libvips-darwin-arm64@1.3.1` | 包声明 LGPL-3.0-or-later，README列出所含原生库及许可证，versions.json列出版本 | 各原生库的原始许可与版权告知。仓库根许可证对应构建脚本，已排除该文件作为二进制许可的替代依据 |
| `@img/sharp-libvips-darwin-arm64@1.3.4` | 同上，按本版本独立记录 | 同上 |

### sharp原生包覆盖（2026-11-08）

[原生来源与覆盖索引](third-party-sources/sharp-native-provenance.json)绑定两个准确npm包、各自构建gitHead、完整安装文件树及versions.json。两原始tarball按npm SHA-512校验，再逐文件比对本机安装内容；不是只相信版本名称。按固定build/posix.sh读取来源URL，不执行该脚本。两版合计45个不同版本的原生源码归档全部取得原始许可/版权文件，归档与每份原文均记录SHA-256。

| 预编译包 | versions.json列出的原生组件 | librsvg完整锁文件原文覆盖 | Rust标准库原文 |
| --- | --- | --- | --- |
| 1.3.1 | 28/28 | 344/352 | 已保存准确nightly的LICENSE/COPYRIGHT及COPYRIGHT-library.html |
| 1.3.4 | 28/28 | 350/357 | 同上，使用本版实际编译器提交 |

两份Rust锁文件合并576个不同版本条目，568个已有原文，剩余8个不同版本待追溯；该集合包含开发、可选和其他平台条目，不能称为全部实际链接。6个发布包缺失的原文根据其自身cargo_vcs_info准确提交补回；每份额外原文还核对Git blob身份。未取得准确来源的旧crate继续留空，未使用仓库当前LICENSE替代。Fontconfig/HarfBuzz未启用的Rust后端与librsvg分开记录。

从两个实际dylib中的/rustc/<commit>路径提取编译器提交，分别匹配官方2026-06-19及2026-09-27 nightly清单。标准库与rustc分发归档均按官方清单的SHA-256核对，保留对应COPYRIGHT-library.html；没有用本机Rust版本或最新版权页代替。

生成目录含325份本批原文及完整索引；与已有原文去重后总计509份。sources.native_audits指向固定哈希索引，生成器核对实际包文件树、原文、输入索引和交付索引；仍标partial，不把这些文件直接当作两个完整bundle已签收。5项负例（输入索引篡改、包身份漂移、假完成标记、交付索引篡改、原文篡改）均被拒，公开资料逐字节恢复。证据/tmp/palsproxy-native-license-negative.log；最终check仍只因两个完整bundle未签收而非零，见/tmp/palsproxy-native-license-final-check.log。

已进一步复现固定配方的目标Rust依赖图，准确范围及原文缺项见下一节；它不等于二进制逐字节重建或最小链接集合证明。上游THIRD-PARTY-NOTICES仅为标识表且Cairo描述跨版本不同，不能替代本次原文；保留实际源码中的原始文本，不自行重写许可判断。原生源码归档留在本地缓存，不放入Git；仓库只保留原文、校验值与来源。无业务或页面改动，不重复798项业务回归与Agent全包。

### 固定配方的目标Rust依赖图（2026-11-08）

两版librsvg源码归档沿用已验证SHA-256，只按sharp固定配方移除image的gif/webp及Cairo的pdf/ps特性。先前直接locked解析因工作区锁文件需更新而失败；固定配方本身先执行cargo update --workspace。复现该步骤后，逐项比较原锁文件的registry名称、版本、来源及checksum，外部版本零漂移，仅移除未启用的图像依赖。随后以现有Cargo 1.94.1执行locked、aarch64-apple-darwin、librsvg-c/capi、normal/build依赖解析，未编译或执行上游源码，也未新增产品依赖。

| 原生包 | 目标构建registry条目 | 已有原文 | 待补原文 |
| --- | --- | --- | --- |
| 1.3.1 | 167 | 162 | block 0.1.6、mac 0.1.1、malloc_buf 0.0.6、objc-foundation 0.1.1、objc_id 0.1.1 |
| 1.3.4 | 165 | 161 | 同上，不含mac 0.1.1 |

两个工作区包不计入registry条目；其librsvg源码原文单独保存。完整锁文件集合继续保留，不删除未用于本目标的测试/其他平台条目。原锁文件、更新后锁文件、目标图全文及各自摘要、配方修改前后摘要和零外部漂移记录均嵌入原生来源索引，随交付provenance一起保存。target_build_graph_verified不代表precise_linked_rust_graph_verified；complete仍为false。

selectors两版和fxhash发布归档本身含明确许可授权头。保存未经改写的源文件头、全文件校验值及提取范围，并分别附其明确引用的Mozilla MPL 2.0/Apache 2.0官方完整文本；不声称发布包含独立LICENSE文件，也不编造MIT版权人。剩余五个版本已找到准确上游标签，标签仍缺完整原文；malloc_buf后来新增LICENSE时源码已不同，未冒充旧版的同源证明。

本批仅改许可证据与离线校验器。图内容篡改、声明外部版本漂移和虚增覆盖三项负例均须拒绝，输入逐字节恢复后再核对。日志：/tmp/palsproxy-native-graph-negative.log、/tmp/palsproxy-native-graph-export.log、/tmp/palsproxy-native-graph-check.log。最终两个完整bundle仍作为缺口报告，不将实际依赖图已解析等同于发布许可已签收；原49/55、88.5%保持。

### react-remove-scroll-bar 同源原文证明（2026-11-08）

官方当前提交 `8ca9ba5ea52de03308fe8ced94f7b159a44d28ff` 仅在2.3.7发布提交 `29e9fcd1eecf7d3b77a767941c4a57fe461fc1e4` 上新增 LICENSE，原源码树未变。已保留[官方原文](https://github.com/theKashey/react-remove-scroll-bar/blob/8ca9ba5ea52de03308fe8ced94f7b159a44d28ff/LICENSE)，未填写或改写版权年份。分别校验官方npm 2.3.7、2.3.8 tarball的SHA-512 integrity后，27个文件中26个逐字节相同，仅package.json的version及react-style-singleton依赖范围不同；被引用依赖自身的许可仍单独登记。

[逐文件证据](third-party-sources/react-remove-scroll-bar-2.3.8-provenance.json)保留两包准确版本、integrity、所有文件SHA-256、元数据差异、官方新增LICENSE的提交及父提交。2.3.8发布gitHead仍不可取得；manifest中git_head是原文所在提交，verification.published_git_head保留npm声明值，不混称找到了该发布提交。采用的是官方为相同代码提供的原文，不能据此声称完成整个发布许可审查。

生成器对该记录核对已安装包的完整文件树及证据文件哈希；独立交付目录third-party/provenance保存同一证据，NOTICE及manifest指向可解析的相对路径；依赖文件变化后必须重新核实来源，不能只沿用MIT声明。四项负向验证（错误文件树、篡改输入证据、越界路径、篡改独立交付证据）均被拒，输入逐字节恢复后check仅报告两个sharp包缺口；证据/tmp/palsproxy-license-provenance-negative.log、/tmp/palsproxy-license-provenance-artifact-negative.log、/tmp/palsproxy-license-provenance-complete-check.log。业务源码/页面未改，沿用798/798及最近Agent全包基线，不重复完整业务回归。
