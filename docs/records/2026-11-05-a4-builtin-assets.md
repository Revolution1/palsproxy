# A4 内置资产目录、复制与实际使用

## 用户任务与定稿依据

对应 D17/D18 和 page-specifications.md 第 7 节的内置/我的/可共享分类。普通订阅默认合并保持不变，内置目录是可复用的固定版本示例。用户查看说明、参数、只读代码，明确复制为自己的私有资产，再进入既有试运行及预览后应用流程。复制不创建订阅、不绑定来源、不执行代码。

目录提供三个已验证示例：全部节点手动选择（独立模板）、脚本结果客户端模板（需要脚本的草案绑定模板）、按名称筛选节点（keyword 参数，留空保留全部）。首次真实组合验证发现独立模板不能与脚本组合，因此保留两类明确标注兼容条件的模板，不把不兼容组合包装为可用。无匹配脚本输出校验失败，不能自动回退到全部节点。

## 模块与接口

- contracts/recipe-builtins：目录摘要与固定版本完整内容契约。
- worker/catalog/recipes：slug/version 发布内容，后续变更新增版本，保留旧版。
- services/recipe-builtins：读取和复制；RecipeService.persistNew 复用加密、创建事务、授权和幂等回执。
- GET /builtin-recipes?kind=template|script 返回摘要，不携带源码。
- GET /builtin-recipes/{slug}/versions/{version} 返回代码/参数和双语说明。
- POST /builtin-recipes/{slug}/copies 使用 {name,version}、Idempotency-Key，无 If-Match。返回新的私有 recipe/version=1。
- 读取需 recipes:read，但公共示例不要求私有 existing_ids。复制需 recipes:write 与 recipes.allow_create，最终事务仍检查实际 Key 状态和授权，新 ID 原子追加到范围。重复请求复用原私有副本回执。
- web recipe-library/builtins：目录/详情；CopyRecipe 和 AssetCode 与共享资产复用，保留现有表单保护、同键核对、只读高亮和懒加载。

OpenAPI、项目 skill、subscription-engine、module-map 已同步。没有新增数据库迁移，没有修改手工预览库或部署。

## 验证证据

定向 recipe-builtins 两项测试通过：目录类型筛选、摘要不带源码、固定版本不存在/非法版本、复制独立私有且同键不重复、改输入同键冲突、Key 无创建权拒绝及创建后可读。实际执行验证独立模板、筛选脚本、模板/脚本组合生成和真实订阅下载，Tokyo 保留/Paris 排除，无匹配拒绝。OpenAPI 201 和无 If-Match 验证通过。

pnpm check 与 pnpm build 通过，日志 /tmp/palsproxy-builtins-{check,build}.log。完整回归 378 项通过，0 失败/跳过，日志 /tmp/palsproxy-builtins-tests.log；末次布局调整及新增独立模板断言后，最终定向与浏览器合计 4 项通过，日志 /tmp/palsproxy-builtins-final.log。

真实浏览器覆盖 zh-CN 桌面和 en 手机：从原资产页切入内置分类、类型筛选及刷新、只读详情、取消复制、确认私有复制、选实际来源执行试运行、不创建订阅、503 读取失败隐藏内容和复制按钮、重试恢复。共享目录复制流程同步回归（含丢响应同键核对），水平无溢出。

## 页面对照

截图 /Users/revol/Documents/Codex/2026-10-29/wo/asset-builtins-{catalog,detail,copy,read-error,test,demo}-{zh-CN,en}.png。已查看桌面目录、手机目录/详情/复制/错误/试运行及演示手机页面。复用双 P、Neutral、侧栏和卡片层级；手机分类页签换行。依据截图将目录条目改为显式纵向 gap，避免全局段落样式压紧描述和版本信息。

演示只有静态代码示例，没有内置固定版本复制闭环；外层视觉与演示比较，交互以页面规格和真实结果验收，不声称复刻不存在的模拟流程。代码只在详情读取并懒加载高亮，列表不提前下载全部源码。

## 结论与后续

内置目录及复制后实际使用主线已接通。D17/D18 和 A4 不关闭：资产/版本删除与依赖影响、完整状态矩阵、生成自动更新及输出变化仍待完成。A0–A3 待验项与 A5–A8 原范围保留，下一步删除依赖流程。
