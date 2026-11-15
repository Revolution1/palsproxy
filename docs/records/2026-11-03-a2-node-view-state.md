# A2 节点清单视图恢复与草稿保护

## 用户任务与实现

节点清单的名称、来源、协议、地区、选择结果和页码保存在地址参数 node_q、node_source、node_protocol、node_region、node_inclusion、node_page 中。修改筛选重置页码并替换当前历史记录，翻页新增历史记录。刷新、返回、详情页签切换和编辑结束后恢复视图。清除筛选只移除这六个参数，保留页面及编辑上下文。

筛选只影响候选清单展示，不写入订阅选择规则。编辑中改变筛选或在清单分页历史间返回时保留草稿；切换详情页签、关闭编辑、更换订阅和改变外部加入来源仍经过草稿保护。已不可用的来源选项保留其 ID，避免选中的条件被静默放宽。

## 模块边界

- lib/use-search-update 复用订阅列表原有的待提交参数合并逻辑，列表与节点清单共享，避免连续操作覆盖条件。
- lib/subscription-node-view 负责参数解析与同一订阅内保留表单的纯策略。
- components/unsaved-changes 接受保留表单的策略回调；具体订阅路由规则由工作台注入。
- subscription-library/node-inventory 负责筛选展示，detail 保留节点视图参数并清理编辑和外部加入参数。

## 已核实证据

读取现有完整执行日志，301 项回归通过，失败、取消、跳过均为零。日志为 /tmp/palsproxy-node-view-tests.log。检查和构建日志分别为 /tmp/palsproxy-node-view-check.log、/tmp/palsproxy-node-view-build.log。

最终浏览器批次的三个用例通过，日志为 /tmp/palsproxy-node-view-final-browser.log，覆盖节点标注、清单预览和视图恢复。新增用例对中英文分别检查翻页刷新、跨页签恢复、编辑名称后筛选、分页返回保留草稿、离开确认与继续编辑、放弃后刷新恢复筛选，以及全程无意外订阅版本写入和横向溢出。纯测试覆盖非法参数回退及草稿保护的路由边界。

本轮逐张查看最终截图，中文桌面 1440×1000 和英文手机 390×844，文件位于 /Users/revol/Documents/Codex/2026-10-29/wo/subscription-node-view-zh-CN.png 与 subscription-node-view-en.png。桌面保留五列筛选和表格，手机使用纵向筛选与节点卡片。共享 Logo、Neutral 主题及保存操作层级保持一致。本轮未重新采集演示版成对截图，先前成对基线见 [A2 对照记录](2026-11-03-a2-inline-source-and-pairs.md)；这两张截图仅证明当前视图布局。

## 演示基线复核

另外查看既有 subscription-pair-inputs-demo-desktop.png，对比当前中文截图。共享 Logo、侧栏宽度、页头主操作、来源选择卡片与下方节点清单的层级保持一致。真实版增加保存前检查和当前数据口径说明，英文手机表单较长，说明密度仍需全页复核。演示的四个详情页签目前在真实版仍合并成三个，高级设置和更新记录的拆分继续属于 A4；演示的当前配置/来源全部节点切换与真实版当前元数据预览也需在历史配置交付时核对，不能据本次筛选恢复关闭这些差异。

## 标注并发的补充回归

subscription-output.test.ts 新增真实来源 API 修改标签的交错执行场景。规则已选中 JP/fast 节点后，在原子准入之前将标签改为 US/空，生成返回 revision_conflict，IP 名额记录仍为零；下一次生成按新标签计算并返回必需来源不匹配。此项覆盖普通来源输出的标注变化，不代表托管来源、保存和全部规则切换矩阵已验收。

追加测试后重新完成 pnpm check、pnpm build 和 302 项完整回归，日志为 /tmp/palsproxy-label-race-{check,build,tests}.log。

## 未完成项

A2 保持进行中。继续规则切换与标注并发变化、原位添加失败恢复、命名链接数量竞争及完整逐页矩阵。迁移 0045 尚未应用到人工预览库，此处测试使用隔离数据库。
