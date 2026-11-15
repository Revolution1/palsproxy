# 用户模型与页面 v0.4 设计记录

2026-10-30。用户确认完整资源梳理后要求更新文档并重设计页面。

## 本轮交付

- 重写 information-architecture.md：资源、操作、影响、分享/节点/代码语义及导航。
- 重写 pages-and-flows.md：页面树、路由兼容、核心流程、慢网与组件约束、实施次序。
- 重写 page-specifications.md：12 类页面/后台逐页字段与主次操作、核心线框、加载/失败/权限/移动端和验收。
- ADR 0003 记录一次创建/更新、默认链接、代码类型分离、来源集合下沉。
- 同步 product、business-design、build-and-release、subscription-engine、data-and-access、source-sharing-capacity、implementation-plan、agent-api-design、README、status 与根约束，区分用户操作和内部阶段。
- API 高层命令属于规划；未发布 OpenAPI 或 capability，不假称已有真实 API。

## 验证与边界

5 份主设计文档的相对 Markdown 链接检查无缺失；pnpm check、pnpm test（4 项）、pnpm build、git diff --check 均通过。只修改文档和仓库约束，未修改前端源码，无新页面截图或浏览器验收。UI 仍运行旧流程，下次按页面地图的实施顺序迁移。未提交、推送或部署。
