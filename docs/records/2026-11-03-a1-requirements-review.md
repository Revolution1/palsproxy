# A1 来源模块逐项复核

日期为 2026-11-03。以页面规格第 4–5 节、原审计 D08–D13 和对齐计划 A1 为基准。本文区分来源本地任务验收和跨批交付，整体项目未完成。

## 需求与证据

| 编号 | 用户任务与实际实现 | 可复现证据 | 依赖与边界 |
| --- | --- | --- | --- |
| D08 | 分类、全量搜索/筛选、分页、多选、用于新订阅或检查已有订阅变更 | source-filters.test.ts 的 53 来源分页/授权验证；source-cards-browser.ts 的卡片、搜索、选择及状态变化；source-subscription-browser.ts 的创建与显式保存 | 订阅页面完整布局、命名链接等继续由 A2 交付 |
| D09 | URL/手动添加、默认私有、分享/IP 策略、保存后后台同步、错误重试、指定格式、只写请求头、周期委托 | source-create-policy、source-import-settings、source-upstream-headers、source-sync-jobs、source-refresh-*；对应 create/import-settings/headers/refresh/sync/upstream 浏览器用例 | 周期授权在真实 scheduled/任务入口测试；外部生产部署属于 A8 后的环境验收 |
| D10 | 五个详情分区、类型/所有者、同步与陈旧状态、节点搜索/过滤、手动逐节点维护及引用影响 | source-nodes.test.ts、source-nodes-browser.ts；手机紧凑摘要及成对截图 | 托管节点可跳到所属服务器节点管理；独立服务器节点详情及协议矩阵继续归 A5 |
| D11 | 统一分享与限制、组员批准/排除、只读预览、原子保存、版本冲突与撤权 | source-sharing.test.ts、source-sharing-browser.ts | 私有默认、扩大范围显式批准、移除及时收紧及 Key 最终授权检查保留 |
| D12 | 绑定与分发区分、授权途径、窗口名额、全量统计/分页、空态、逐成员停止 | source-usage-details/usage-storage/usage；source-usage-browser.ts 与 sharing 浏览器 | 仅展示产品可观测的分发记录；实际代理在线与流量仍由 A5 验证 |
| D13 | 安全更新记录、暂停刷新/分发、归档/恢复、删除及影响/并发检查 | source-lifecycle、source-nodes 的历史测试；lifecycle/nodes 浏览器 | 删除保留历史且不级联删除他人的订阅，托管源生命周期保留服务器投影约束 |

实际文件位于 apps/worker/test 和其 integration 子目录。功能验收同时核对截图和业务断言；演示中旧详情弹窗不覆盖文字规格的独立路由要求。

## 本轮发现与修复

已选来源在另一操作中暂停分发后，原卡片复选框也被禁用，用户无法单独移除该项。调整为已选项始终允许取消；未选且不可用的来源仍不能加入。选择上限继续限制新增，来源授权仍由保存/下载的服务端规则检查。

浏览器通过正式生命周期 API 将已选来源暂停，刷新列表数据后取消该项，确认另一个来源仍被选中，并确认暂停项不能重新勾选。修复前断言实际 disabled=true 而预期 false，日志为 /tmp/palsproxy-selection-red.log。最初一次复现脚本使用了错误的中文状态文案，校准后才得到上述有效失败证据。

批选创建/加入已有订阅的历史浏览器脚本使用本地预览实例。本轮新增隔离 fixture 测试，覆盖桌面与手机，验证两个来源一次创建默认链接、再次添加时去重、保存前资源不变、保存后保留原输入并加入新来源、原链接保持。

## 当前验证

检查、构建通过，来源原有十四项浏览器用例全部通过。273 项完整回归通过；新增隔离批选用例在桌面与手机通过，单独日志为 /tmp/palsproxy-a1-review-selection.log。当前合计十五项来源相关浏览器用例通过。日志为 /tmp/palsproxy-a1-review-{check,build,browser,tests}.log。

截图目录为 /Users/revol/Documents/Codex/2026-10-29/wo。正常桌面/手机卡片及创建/详情成对截图已重拍，新增 source-selected-paused-{zh-CN,en}.png 展示暂停但仍可取消的选择状态。

来源当前已支持组合的本地管理主线已有逐项证据，可进入 A2 的订阅主批次。此结论不关闭下述跨批依赖或全站验收。

## 后续范围

A2 继续完成订阅列表、原位添加来源、创建与概览、命名链接、复制/删除和历史等任务。A5 的独立托管节点、DNS/证书及完整协议支持，A8 的全站角色/失败/慢网/可访问性和迁移环境验收保留。上述依赖不因 A1 的局部通过而删除，也不视为整体设计对齐完成。
