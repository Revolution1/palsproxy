# 订阅内编排首版 · 本地验收

2026-12-16 在本地 SPA、Worker 和隔离 D1 上使用合成数据。设计范围见[订阅内编排与分流方案复用](../subscription-routing-design.md)。已有订阅继续使用原版本，组和规则调整保存在当前订阅的 `routing.custom`。沿用现有版本校验、历史、链接、来源授权和分发准入，无新增迁移。

## 办公订阅副本

1. [节点表](assets/2026-12-16-subscription-routing/composer-nodes.png)显示已选 6 个、方案使用 5 个。节点勾选只改变候选范围，点击加号或拖动可将单个节点加入组。开启批量分组后再单独选择组成员。更换方案时可先用当前候选试运行结构化模板，取消不会替换草稿。
2. [新建美国主备](assets/2026-12-16-subscription-routing/composer-fallback.png)时选择故障转移，用上下按钮改变顺序并复原。刚建好的组会提示尚无流量指向它。在 [Daily 出口](assets/2026-12-16-subscription-routing/composer-groups.png)选择美国主备后，两条规则通过 Daily 间接引用它。
3. 预览返回 6 个节点、3 个组和 154 条规则。展开第一条可追踪到两个美国节点。一次保存后刷新仍是 6 个节点。另用 API 验证复制、保存、再次复制、读取、脱敏预览和模拟客户端下载。原订阅仍用 5 个节点，原始 YAML 注释、端口、更新域名例外、公司组 4 个成员、国内直连和副本链接均保留。
4. 缺少固定成员、循环引用、跨账户访问、直接套用不兼容的 sing-box 主备策略均失败。清除本地调整可回到原模板。生成时缺少成员与交付后客户端检测到线路超时是两种情况。本次只验证配置和成员顺序，未模拟真实线路中断。

## 同页编辑与方案复用

- 桌面从节点表用加号和拖动分别把备用节点加入 Daily，撤销后仍有 6 个候选。批量分组后可直接调整名称、策略和顺序。修改规则行的出口时，域名命中结果跟随更新。点击组图标可定位组名，编辑过程中订阅地址和查询保持不变。
- [内置预设](assets/2026-12-16-subscription-routing/composer-catalog.png)区分智能分流、极简分流、地区分组和主备线路。选择已有订阅后直接试配。[把 Daily 改为主备](assets/2026-12-16-subscription-routing/composer-reuse.png)，指定主节点和备用节点后仍是 3 组、154 条规则。撤销后恢复嵌套组。
- 另存为个人方案通过既有 API 创建私有 YAML，读回版本确认不包含三个测试来源的 ID。整套复用时分别指定两个固定节点，恢复到 6 个节点。试配前后原订阅版本号和绑定均未改变。
- 只添加 Daily 时，选择预览包含它引用的美国主备。单元测试核对组名冲突和引用重映射。[只取 Office 的 151 条规则](assets/2026-12-16-subscription-routing/composer-parts.png)并指定 Daily 后，草稿变为 305 条，保留原有兜底，可撤销。
- [窄屏策略组](assets/2026-12-16-subscription-routing/composer-mobile-edit.png)直接在节点表下方改名和撤销。此前的[组编辑](assets/2026-12-16-subscription-routing/composer-edit-group.png)和[规则跳转](assets/2026-12-16-subscription-routing/composer-rule-group.png)截图仅作上一版对照。

## 新建订阅

英文 390 px 窄屏从方案库发起新建订阅，先选来源并尝试极简预设，再恢复官方分流。复核了清除试配参数不会触发放弃草稿的确认，修改来源参数或离开订阅页仍需确认。选择需要两个来源的结构化模板后，在当前页指定 Daily 与 Office，匹配 5 个节点。批量加入两个域名后，[规则页](assets/2026-12-16-subscription-routing/composer-rules.png)显示精确例外先于后缀规则命中。取消恢复默认后输入仍在，创建后读回 156 条规则。中文 1440 px 桌面和英文窄屏均检查了页面横向溢出。

## 验证范围

- `pnpm check`、`pnpm build` 通过。批量回归 `pnpm test` 通过 1,007 项，失败 0 项，跳过自动域名界面、sing-box 和 Mihomo 原生客户端三项。后续针对待绑定项转换、同页路由和离开保护分别复核 `plan-reuse.test.ts` 和 `subscription-node-view.test.ts`，均通过。
- 浏览器通过订阅编排、内置示例、桌面控件、桌面创建更新、节点清单、脚本绑定和智能分流共 7 个场景。主要入口为 `apps/worker/test/integration/subscription-local-routing-browser.ts`，订阅后端验收见 `apps/worker/test/subscription-local-routing.test.ts`。
- 结构化模板与可编辑预设支持可视化调整。智能分流和自定义脚本保留原参数、试运行与源码查看方式。方案库批量更新遇到本地修改时会停止，须从订阅里检查版本和调整。独立规则集、自动合并版本、基础配置覆盖留待后续。
- 未部署，未访问真实订阅或节点。未实测 Supabase RPC、线上资源预算和原生客户端的故障切换。
