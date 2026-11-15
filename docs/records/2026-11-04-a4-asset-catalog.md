# A4 资产版本与订阅依赖

## 用户任务与边界

用户从资产详情直接找到指定版本，查看哪些订阅仍绑定它，再进入该订阅检查高级处理。版本清单展示全部已上传版本，分页而非只能逐个前后切换。列表使用数量覆盖全部版本，版本行使用数量只覆盖该固定版本；暂停订阅仍保留绑定。读取、切换和查看依赖均不写订阅，也不自动升级版本。

本次是 D17/D18 的一部分，不能关闭 A4：共享/内置目录、共享复制、资产到订阅的预览确认应用、参数约束完整说明和完整草稿/异常矩阵仍待完成。订阅生成层的自动更新/输出变化记录及 A5–A8 范围保持不变。

## 实现与权限

- GET `/api/v1/recipes/{id}/versions` 返回倒序版本、当前最新上传版本及固定版本使用数量。正整数游标每页最多 50 条，上传新版本不改变旧版本游标边界。
- GET `/api/v1/recipes/{id}/dependencies` 支持可选 version、UUID 分页，只返回当前有权读取的订阅 ID、名称、状态与绑定类型/版本。
- `recipe-dependency-access` 统一列表计数、版本计数和依赖读取的订阅边界。各读取事务同时校验身份、资产所有权与当前 Key 范围；Key 无 subscriptions:read 时计数 null、依赖接口 403。
- 复用 shadcn Sheet、Badge、Button、查询错误和分页组件。版本列表与依赖抽屉分为独立模块；schema、路由、服务、repository 各自负责契约、入口、用例和数据访问。
- 刷新失败隐藏旧依赖名称，重试重新读取；关闭抽屉清除局部分页。版本选择和刷新保留列表分类，版本页签和分页进入 URL。OpenAPI 与 agent 指引同步。

## 验证证据

- `recipe-catalog.test.ts`、`recipe-library.test.ts` 三项专项通过：53/54 个真实上传版本跨页、51 个实际绑定订阅跨页、固定版本计数、暂停状态、跨成员拒绝、Key 实时撤权、无 scope 与空范围、无配置/秘密泄露、OpenAPI。隔离测试在两个造数批次之间推进限流窗口，正式产品限流保持原样。
- `recipe-catalog-browser.ts`、`recipe-library-browser.ts` 两个真实浏览器流程通过，中英桌面/手机均覆盖版本选择、刷新深链接、分类返回、依赖明细、503 后隐藏旧名称与重试。前后比较实际订阅行，确认浏览不修改修订或版本。
- 类型检查与生产构建通过。完整回归结果见本记录后续验证结果；不能以专项通过代替全套通过。

截图位于 `/Users/revol/Documents/Codex/2026-10-29/wo/`：

- `asset-versions-{zh-CN,en}.png`
- `asset-dependencies-{zh-CN,en}.png`
- `asset-version-dependencies-{zh-CN,en}.png`
- `asset-library-{zh-CN,en}.png` 与 `asset-library-demo-{zh-CN,en}.png`

已人工检查桌面版本列表、桌面依赖抽屉、英文手机版本列表/版本依赖，以及演示桌面截图。侧栏、Logo、Neutral、内容边距保持一致；移动端信息自然换行，无水平溢出。演示资产页没有完整版本和依赖明细，因此这些区域依据页面规格补全，不能将不存在的演示交互冒充逐元素比对通过。截图数据为隔离测试数据，未替换手工预览库。

## 下一步

复用现有订阅读取、组合试运行与版本化更新服务，完成资产选择目标订阅、预览变更、明确确认应用的任务。必须保留另一处理阶段、来源筛选、参数、链接、暂停状态及成本记录；参数重置与替换影响明确展示，失败或冲突后重新确认。不能直接绑定资产而省略定稿的预览过程。

## 最终验证结果

`pnpm check`、`pnpm build` 通过，`pnpm test` 370 项全部通过（无跳过）。日志分别为 `/tmp/palsproxy-catalog-check.log`、`/tmp/palsproxy-catalog-build.log`、`/tmp/palsproxy-catalog-full.log`。当前没有 Agent 改动、数据库迁移或部署。全计划继续执行，不因本批通过而关闭。

最终构建的两个浏览器流程再次全部通过，日志 `/tmp/palsproxy-catalog-browser-final.log`；最终英文手机版本截图已复看。演示对照仍受上述覆盖边界约束，不作为未实现资产共享/应用流程的验收证据。
