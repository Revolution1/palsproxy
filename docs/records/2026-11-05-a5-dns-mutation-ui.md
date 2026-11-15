# A5 活动绑定更新、删除与继续提交页面

## 用户操作

活动 DNS 绑定卡片现在有更新解析、删除解析和解除绑定三个明确入口；后者保留外部记录。读取操作状态尚未完成、失败或有未终结操作时，绑定变更入口暂不可用，引导先处理当前操作。

更新预填最后确认的 IPv4/IPv6/TTL → 检查变更 → 展示固定的 before/after → 明确确认。删除先检查服务商状态并展示拟删除记录，用户勾选影响确认后才允许提交。无变化/冲突/预览失效不提交。关闭编辑沿用草稿保护；预览确认阶段保持绑定身份、节点版本和预览 ID，不随背景刷新偷偷替换内容。

确认响应丢失保留相同正文与幂等键，可以重试原请求；不会返回编辑状态创建新意图。提交前服务商不可用时关闭返回状态区，可用“继续确认”读取原预览并提交同一 prepared 操作，也可取消。已提交的未知操作继续使用已有只读恢复入口。继续确认发生错误时先返回读取当前状态，不盲目循环提交旧 revision。

## 组件和样式

- `DNSAddressFields` 复用 React Hook Form 和 shadcn Input/Textarea/Label，初次绑定和更新使用同一地址表单。
- `DNSMutationReview` 组合现有 DNSRecordRows/Alert，统一差异与删除影响说明。
- `DNSBindingMutation` 管理编辑/预览/幂等确认；`DNSMutationResume` 只处理原 prepared 操作，不新建变更；绑定卡片和操作面板仅组合流程。
- 双语词条完整，按钮/Checkbox/弹窗均复用现成组件。
- 截图发现 Portal 弹窗边框未继承统一底色，呈现过黑边线。补充 Tailwind base 层统一 border-color:var(--border)，既有显式状态边框仍可覆盖。不引入单页特殊配色。

## 验证与视觉复核

新增浏览器用真实 Worker/API/数据库与模拟服务商走完整流程：初次绑定 → 更新表单/差异 → 确认响应丢失 → 原键/原体重试且仅一次更新写入 → 删除勾选 → 删除确认/历史 → 刷新保持。另一模式覆盖提交前服务商失败、从原操作继续确认、不创建新操作，再删除。均覆盖 zh-CN 桌面 1440 与 en 手机 390，断言无横向溢出。

首次 prepared-resume 测试按钮名称与既有词条不一致，修正为页面实际的“继续确认 / Continue confirmation”“返回并刷新 / Back and refresh”后通过，不改产品文案迎合错误定位。

截图位于 `/Users/revol/Documents/Codex/2026-10-29/wo/`：
- `dns-mutation-update-{lost-response,prepared-resume}-{zh-CN,en}.png`
- `dns-mutation-delete-{lost-response,prepared-resume}-{zh-CN,en}.png`
- `dns-mutation-result-{lost-response,prepared-resume}-{zh-CN,en}.png`

已查看最终桌面更新差异和手机删除确认：Neutral 边框、明确前后值、影响说明、未勾选不可提交、无横向溢出；沿用此前对照过的节点演示双 P、页面层级与四页签，没有把供应商操作改成独立的域名页面。演示无同状态 DNS 删除证据，不伪造同状态数据。最终新增及既有 DNS 浏览器 16/16 通过；`pnpm check`、`pnpm build` 通过；完整 `pnpm test` 465/465 通过，约 339 秒。日志 `/tmp/palsproxy-dns-mutation-ui-{check,build,tests,final-browser}.log`。

## 剩余范围

本地模拟供应商流程不替代真实授权环境验证。A5 仍需处理节点版本变化后的未终结 DNS 操作、完整历史浏览、公网权威检查、证书签发/部署/续期及协议矩阵等；A6–A8 等总计划未因此完成。没有部署、真实 DNS 修改或手动预览数据库迁移。
