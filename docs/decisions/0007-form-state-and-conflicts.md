# 0007 表单状态、字段错误和版本冲突

2026-11-02，实施中。

复杂表单统一选用 React Hook Form 与 @hookform/resolvers，继续复用 contracts 中的 Zod schema。UI 保留 shadcn 字段、Select、Alert 和 AlertDialog，不为校验或脏状态再建第二套表单引擎。依据 [shadcn 表单指南](https://ui.shadcn.com/docs/forms/react-hook-form) 和 [React Hook Form reset](https://react-hook-form.com/docs/useform/reset)。

`useVersionedForm` 只补充资源版本与撤销草稿的业务规则。查询更新不以 revision 作为编辑器 key，不因后台刷新而销毁草稿。表单字段未改变的外部更新可以推进版本基线；编辑字段也被外部改变时须显示冲突，由用户选择加载最新内容或检查后保留草稿。后一动作本身不写入，不自动重试，也不关闭服务端 If-Match 校验。

记录与名称属于独立表单，保存其中一项不能重置另一项。后台重取失败有旧数据时保留表单和错误提示，初次加载无数据才阻断内容。字段错误使用稳定 code 和有界 path，服务端不回显输入或 Zod 消息；前端以双语词条显示，关联 aria-invalid/aria-describedby，秘密不进入错误、日志或浏览器持久存储。

当前先迁移成本记录、订阅编排和服务器/站点名称。来源、分组等复杂表单随对应对齐切片迁移，未迁移部分继续列入差异，不能因引入库即宣称全站完成。
