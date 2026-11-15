# 节点连接页的 DNS 授权管理

具体节点“连接与证书”页新增 DNS 授权区，不新增全站 DNS 页面。该区管理所有者可复用的供应商授权，调用已经实现的 DNSConnection API；尚不绑定记录、不调用供应商、不宣称 DNS 配置成功。完整托管路径仍包含授权验证、绑定、预览、确认、写入恢复和解析检查，不能以本轮表单替代这些范围。

## 用户流程

默认折叠我的授权列表，保留“添加 Cloudflare 授权”入口和作用说明。新建表单包含名称、zone ID/域名、允许的完整域名和只写 token；预填当前节点域名，但不会猜测所属公共后缀/zone。IP 节点不自动填入域名白名单。保存后直接读取并显示新对象，不依赖它恰好位于列表第一页。展开列表清除单独的新对象卡片，避免同一个授权重复展示。

卡片显示 zone、允许名称、当前节点地址是否被包含，以及“已保存·未验证”或“已撤销”。名称包含仅表示应用白名单允许，不代表节点已绑定。有效授权可更换令牌或撤销；撤销确认解释只清除本地密文、阻止新使用，已有记录仍保留。撤销后无写操作按钮。列表按服务端 next_cursor 翻页，只有一页时不显示无用翻页控件；读取失败隐藏旧数据并可重试。

表单复用 React Hook Form、共享运行时 schema、shadcn Input/Textarea/Dialog/Alert、全局草稿保护与命令 hook。字段错误使用双语词条并标记 aria-invalid；令牌为 password 字段，重新打开不回填。保存结果未确认时冻结原字段，用同一正文和幂等键重试；关闭前提醒先核对已保存授权，避免重复创建。关闭含未保存输入的表单仍需放弃确认。

## 工程和视觉

machine-library/dns-connections 只组合授权区/卡片/列表；dns-credential-forms 负责编辑和确认；所有写入仍经过版本化 API。useCircleCommand 增加可选 gcTime，本次敏感表单使用 0，不让已卸载表单的 mutation 长期留在缓存；未改变其他调用默认行为。没有把 token 写入浏览器持久存储。

保留相扣双 P、Neutral、四页签和连接页归属。初次截图发现旧全局 label margin 导致表单过长，新增仅作用于 dns-credential-form 的 margin 重置，间隔由 flex gap 控制。最终英文 390×844 截图可完整看到填写区域和保存/取消按钮。弹窗使用视口截图，避免 fullPage 截图把固定遮罩错误铺到滚动长页的位置。

截图位于 /Users/revol/Documents/Codex/2026-10-29/wo：dns-credentials-{zh-CN,en}.png、dns-credentials-editor-{zh-CN,en}.png；与 dns-connection-demo-{desktop,mobile}.png 同页签对照。演示中的解析方式选择、记录预览、自动证书策略仍是待实现差异，没有伪造“检查通过”。实际授权列表可折叠，适应用户拥有多个区域/历史撤销授权的情况。

## 验证

浏览器通过正式 fixture API 验证空字段的本地化错误、新建（提交成功后丢响应）、同幂等键重试只创建一次、密码输入遮蔽、重新打开空 token、轮换版本、列表展开不重复、503 隐藏/恢复、确认撤销及操作消失、取消草稿、无 localStorage/sessionStorage token。覆盖中文桌面与英文手机。另回归同页保存 DNS 检查和预期地址的两个流程。最终结果补记如下。

未改变后台权限规则、未迁移人工预览库、未调用真实 DNS、未提交或部署。A5 与全计划保持未完成，下一步仍需实际绑定与预览流程，以及 API Key 页面中的 DNS 任务范围编辑。

最终验证：完整 pnpm test 431 项通过，0 失败/跳过（/tmp/palsproxy-dns-credentials-ui-tests.log）；最后间距/字段错误调整后 pnpm check、pnpm build 通过，三个中英浏览器流程全部重跑通过（/tmp/palsproxy-dns-credentials-browser-final.log）。最终手机弹窗和桌面连接页截图已再次查看；完整回归在末尾 UI 调整前启动，不将其声称为末尾 UI 的全量重测。凭证页面本身及同页两条已有 DNS 流程由最终浏览器结果覆盖。
