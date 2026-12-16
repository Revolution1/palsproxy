# 第三方依赖与交付告知

## 当前清单

当前登记 327 个依赖版本，其中 npm 275 个、Go 模块 51 个、Go 标准库及其 vendor 告知 1 组。按 SHA-256 去重后交付 541 份文本，含发布方告知、原始声明和配套许可全文。包级告知缺失 0 项。两个 sharp 预编译包的二进制归因仍为 `partial`，见[本轮核对](records/2026-12-16-node-health-and-notices.md)。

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

## sharp 预编译包的许可与版权告知（2026-12-16）

按 npm 发布包的 SHA-512 和文件树分别核对 `@img/sharp-libvips-darwin-arm64` 的 [1.3.1 原始告知](third-party/licenses/47083f1ae7e990f74a56f576bcb8434051cb84ed1982fa57932720869e5147fe.txt) 与 [1.3.4 原始告知](third-party/licenses/5dd6d3c034f925604681d49b7bedc71bd08dcf3d0cfc6d16b9f0569497d700dc.txt)。两份 README 各自保留，含不同的 Cairo 条目。两个版本均声明 `LGPL-3.0-or-later`，分别关联 GNU 发布的 [LGPL v3](https://www.gnu.org/licenses/lgpl-3.0.txt) 和 [GPL v3](https://www.gnu.org/licenses/gpl-3.0.txt) 全文。仓库根目录构建脚本的许可不作替代。

| 版本 | 原生库原文 | 目标 Rust 图中已有完整告知 | 另附发布声明与标准全文 | 两类合计 |
| --- | --- | --- | --- | --- |
| 1.3.1 | 28/28 | 162 | 5 | 167/167 |
| 1.3.4 | 28/28 | 161 | 4 | 165/165 |

[原生来源索引](third-party-sources/sharp-native-provenance.json)保留每个声明的精确归档路径、摘要和标准文本来源。两个锁文件合计 576 个不同版本，568 个已有原文。其余 8 个均按锁文件校验发布包并保存原始 Cargo.toml，其中 5 个进入目标构建图，另外 3 个是 difflib 和两个 Windows 目标包。同步保留 mac 的 README 和 Windows 包的源码版权头。标准文本采用 [SPDX 的 MIT 原文](https://github.com/spdx/license-list-data/blob/v3.26.0/text/MIT.txt) 和 [ASF 的 Apache 2.0 原文](https://www.apache.org/licenses/LICENSE-2.0.txt)，按各包声明分别关联。

`missing_notice_files` 统计缺少包级告知的依赖。`pending_required_crate_originals` 仍列出没有随版本发布独立许可全文的目标依赖。MIT 模板中的年份与版权人占位符保持原样，不从作者字段推断。精确二进制链接集合、剩余版权归因和项目分发许可仍须分别核对。下方日期记录保留当时的计数与校验结果。

## 历史记录

2026-11-13：工具链采用官方核对的最新稳定Wrangler4.161.0、Go1.27.4。Wrangler传递依赖Miniflare5.20261110.2-beta为显式工具链例外，产品直接Miniflare仍稳定4系列。四个新增CLI/模拟器/workerd版本按准确registry integrity和官方发布提交补齐顶层原文；Miniflare缺npm gitHead时通过官方精确版本标签解析提交。workerd平台包使用同版本主包的发布提交，不能据此声称原生二进制全部嵌入依赖已审计。生成及检查仍报告下面两个既有sharp缺口，非零状态不改成通过。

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

### 先前核对（历史）

2026-11-07再次定点核对精确2.3.8 npm tarball：27个文件中没有LICENSE/COPYING。官方提交API无法返回该gitHead，发布标签也没有2.3.8；这不是本地安装遗漏，仍不能拿2.3.7的原文替代。两个sharp-libvips安装包同样未附原始许可文件，1.3.4的README列出29项嵌入库；后续需依据各自versions.json逐库收集对应发行版原文。本次仅核实缺口，未变更依赖版本或重跑完整回归。

这些缺口保留在 `missing_notice_files`。清单检查通过所需条件是原文齐备且全部输入/内容校验一致；发布验收还须完成上面的产物与许可审查。

Naive编解码使用固定sing-box v1.14.4的原始单文件及GPL-3.0-or-later许可，通过本地 `palsproxy/naivecodec` 模块接入。来源、原模块校验与源文件SHA-256位于 `apps/agent/third_party/naive-codec/UPSTREAM.md`；告知清单记录该本地替换树的内容指纹。

2026-11-07 VLESS额外加密批次增加固定@noble/post-quantum0.7.1及其依赖；原始MIT文本随安装包收集。清单同时发现已使用的@bufbuild/protobuf2.11.0缺少原文，按npm精确版本gitHead db9f9b8dcb6bbcd2b6661f776d098146aa5fe9f4及锁定integrity补齐根Apache原文与varint.ts前32行未经改写的Google BSD告知。sources.json保留完整源文件SHA-256及提取范围；未借用其他版本。最终305版本/188原文，仍有原3项缺失，命令继续非零报告。


### 三平台实际产物与告知范围（2026-11-08）

首次产物审计确实失败：macOS Agent含purego v0.11.1，旧清单只解析Linux因而未记录它。现按实际三平台/CGO设置补齐，使用模块缓存准确版本随附LICENSE；其原文SHA256 b40930bbcf80744c86c46a12bc9da056641d722716c378f5659b9e555ef833e1与既有Apache原文去重，因此版本308→309、原文仍509。没有安装或升级依赖。export/check均完成新清单指纹核对后，仅因原两个完整libvips bundle未签收而退出1，不能称许可检查通过。日志/tmp/palsproxy-darwin-license-export.log、/tmp/palsproxy-darwin-license-check.log。

[实际产物范围快照](third-party-sources/release-artifact-provenance.json)和[逐模块记录](third-party-sources/release-artifact-modules.json)对应本地构建，不是发布许可批准：

| 产物 | 已核对技术证据 | 证据边界 |
| --- | --- | --- |
| Worker JS/WASM | 来源映射761项，其中740项与已安装/项目文件字节匹配，21项仅为上游映射；33个npm包。WASM与准确QuickJS包文件字节匹配 | 21项包括一个没有sourcesContent的上游映射，未伪造源文件验证；不能按来源映射推断所有传递义务已满足 |
| 前端 | 通过现有Vite构建钩子获取943个发射模块项、89个npm包；57个生成文件与现有dist逐字节匹配，60个静态常规文件有独立哈希 | 包含三个编译器生成模块；模块记录不等于全部字体/图片输入或法律范围判定。60是该目录快照的常规文件口径，非早先Wrangler日志计数 |
| Agent | 三个正式二进制各自模块元数据及CGO标志与清单一致：macOS47、Linux各49个依赖模块；另核对准确Go标准库 | 不等于完整源码分发或许可证兼容性签收；Linux运行/跨平台构建证据独立维护 |

合并上述171个已归因组件（含Go工具链）的现有告知原文哈希均匹配。它们不包含sharp/libvips；项目内sharp仅被品牌生成工具导入，现有前端文件树不含原生库文件，Worker映射与Go模块列表没有该依赖。该事实只界定本次被检查产物，不删除全工作区保守清单中的开发/构建依赖，也不判定只有这些组件需要告知。生成品牌图片/路径使用的原始字体与构建输入继续保留在全工作区告知范围。

原始审计对未发布的上游TS源路径、空sourcesContent及npm子路径package.json作了明确区分，未把其当作产品缺陷或虚构独立包；最终原模块记录与摘要归档。轻量只读review未发现目标/CGO映射虚构或把快照误称发布批准。项目发布许可证、完整源码/告知交付及两个原生bundle仍未完成，未上传或部署。业务/页面/Agent代码未变，不重复全站回归、Go全包或截图。


### 正式面板部署后静态产物核对（2026-11-08）

初始化入口复用Brand并补主邮箱提示后，使用同一Vite构建钩子重新读取943个模块项、89个npm包，依赖集合未变化。57个发射文件与当前dist逐字节一致；60个静态常规文件再通过正常TLS从https://palsproxy.revol.one读取，HTTP 200且全部SHA-256匹配。当前模块/静态快照已刷新，[公网逐文件证据](third-party-sources/release-public-static-assets.json)关联部署时版本3095138a-0ce2-4eaa-b584-7394ab409734；此前快照保存在本地Git忽略的work/deploy。日志/tmp/palsproxy-release-artifact-post-deploy.log、/tmp/palsproxy-public-asset-check.log。

该公网核对只证明静态资源内容，不证明远端Worker模块字节或完整OAuth/业务验收；Worker与Agent原本地模块证据保持独立。项目发布许可证、源码交付与两个原生bundle缺口仍未签收。本轮只做产物专项，没有重复全站/Go回归或更改依赖。


### 当前正式产物刷新（2026-11-08，e5906b1c）

当前交付归因已经刷新到实际部署e5906b1c-1e04-4c14-88c9-22a3f3e8d03e：Worker entry.js本地dry-run/正式下载SHA256一致，60个公开静态文件逐字节匹配；57个发射文件、943模块/89个前端npm包以及三平台Agent归因通过，共170个实际引用组件的告知原文核对一致。Worker/前端/Agent实际引用不含sharp；这不消除工作区原生开发依赖的两个完整bundle缺口，也不代替项目许可证或兼容性决定。远端WASM为非File字段，仍不声明其二进制已验证。详见release-artifact-provenance.json、release-public-static-assets.json及独立批次记录。
