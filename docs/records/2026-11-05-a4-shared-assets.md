# A4 朋友圈共享资产与独立复制

## 定稿任务与实现

对应 D17/D18 的可共享目录和“复制共享模板/脚本只复制逻辑与参数”。资产所有者明确选择一个固定版本共享到当前朋友圈；新上传默认不改变共享版本。其他有效成员可查看代码和参数定义，复制成自己的私有资产，再走现有试运行/应用流程。复制不创建订阅、不执行代码、不复制作者的来源绑定、链接或参数覆盖值。

共享目录与“我的上传”并列，复用类型筛选。私有读取接口保持所有者边界，共享内容通过独立接口读取。共享页面展示公开作者名，不展示邮箱、私有最新版本或别人订阅使用数量。原图双 P 品牌与 Neutral 样式保持一致，网页无代码编辑/文件上传入口。

停止共享阻止未来读取和复制，不收回已成功复制的独立代码。代码本身包含的常量会随代码复制，发布确认要求先检查源码；不能声称系统自动识别并清除上传代码中的硬编码秘密。

## 模块与数据

0057 新增 recipe_shares：published_version nullable、独立 revision。已有资产回填私有，后续 recipe 创建在同一事务通过 trigger 初始化，未修改现有版本密文。上传 revision 和分享 revision 不混用。

契约、路由、service、repository 分层；RecipeService.persistNew 复用既有加密存储/幂等回执/Key 新资源授权，复制提交追加共享修订和作者状态的最终 guard。复制内容以接收者的 owner/id/version 重新加密。

前端 sharing 维护分享确认；shared-list、shared-detail、shared-copy 分别负责目录、只读详情和复制表单。复制采用 RHF/共享契约校验、未保存保护和既有命令 hook。名称在不确定结果时锁定，同键核对回执；分享确认锁定打开时的分享修订，不能悄悄使用后台刷新的新修订覆盖操作。

## API

- GET /recipes/{id}/sharing：所有者读取分享状态。
- PUT /recipes/{id}/sharing：{published_version}，If-Match 使用分享 revision；null 撤回。
- GET /recipe-shares：kind 和 UUID 分页，当前权限内的明确共享版本。
- GET /recipe-shares/{id}：仅当前共享固定版本和公开作者信息。
- POST /recipe-shares/{id}/copies：{name,version}、分享 If-Match、Idempotency-Key，返回新的私有 version=1。

Key 读取需 recipes:read 和原共享 ID；复制另需 recipes:write allow_create，成功原子授予新 ID。源分享撤回后，已经成功复制的回执仍按接收者对副本的当前权限核对，不能再次生成副本。OpenAPI 和 skill 操作说明同步。

## 验证

8 项定向验证通过（recipe-sharing 与原上传测试），覆盖：默认私有、所有者才可发布、发布版本固定、私有新上传不泄露、独立私有副本、撤回后的旧副本/幂等回放、当前 Key scope/range、作者停用、在途撤回回滚、0057 有数据迁移、51 条真实发布资产跨页与类型筛选。日志 /tmp/palsproxy-sharing-target.log。

完整回归 376 项通过，无失败/跳过，日志 /tmp/palsproxy-sharing-full.log。最终 UI 的统一表单、确认修订锁定和文件拆分之后再次运行类型检查、构建及两个浏览器流程全部通过，日志 /tmp/palsproxy-sharing-{check,build,browser-final}.log。未重新迁移手工预览数据库或部署。

最终浏览器流程覆盖 zh-CN 桌面与 en 手机：发布取消不修改、确认后另一成员看到共享、只读代码、私有复制、默认不再共享、复制实际成功但响应丢失的同键重试、只生成一份副本、停止共享后拒绝读取和复制但保留私有副本。原资产列表/分类/固定版本路由流程同步回归。

截图位于 /Users/revol/Documents/Codex/2026-10-29/wo/asset-sharing-{catalog,detail,publish-confirm,copy,private-copy}-{zh-CN,en}.png。已人工检查共享桌面目录、英文手机只读详情与复制弹窗、桌面发布确认。参考已有 asset-apply-demo-{desktop,mobile}.png 的品牌、侧栏与卡片层级；演示未实现完整共享交互，该部分以定稿规格和真实跨成员结果验收，不能声称与不存在的演示交互逐元素对照。

## 剩余范围

本批没有关闭 D17/D18 或 A4。内置资产目录、资产/版本删除及依赖影响、参数完整说明、共享目录完整浏览器分页/异常矩阵、所有代码组合和订阅生成自动更新/输出变化仍待完成。A0–A3 待验项与 A5–A8 范围不变。
