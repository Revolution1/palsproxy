# A4 保存后的输出节点变化

历史页原来只有保存时节点总数，用户无法判断两次保存之间实际处理结果的变化。现在成功创建、更新和恢复时保存处理后的节点投影，并比较上一条成功配置记录，显示新增、移除和改名计数。比较涵盖来源选择、别名和模板/脚本结果；三项为零不表示连接参数、规则或顺序完全相同。

## 实现与边界

- 0060 为 subscription_history 添加可空 output_ciphertext 和 node_changes；旧密文、修订、链接不变，没有操作人工预览实例的数据库。
- validate 在真实编译及 renderMihomo 校验后通过 prepareRecipe 取得处理结果，复用现有 NodeRef 和名称投影。独立 subscription-output-history 模块负责安全投影与比较，不再用候选节点数猜测输出变化。
- 仅引用、展示名和协议进入加密快照，密文绑定 owner/subscription/history/revision，绝不存完整连接配置。API 只暴露三项计数。没有历史投影时返回 null，首次保存与旧数据的说明区分显示。
- 配置与快照仍在同一授权/修订守卫事务提交。上一份输出由仓库按本人和订阅读取，修订竞争拒绝保存；篡改/串换密文不能得到虚假差异。保存不调用分发准入，不占 IP 名额。
- 历史列表、详情契约及产品 skill 同步。双语 UI 沿用现成 Collapsible/Badge/Button，不增加新组件库。

## 验证

9 项专项通过：处理结果、旧历史、摘要、分页兼容；3 项浏览器流程通过：历史/错误恢复、历史比较、新增输出差异。最终文案和不占 IP 断言后，4 项定向/浏览器检查通过。日志分别为 /tmp/palsproxy-output-history-target.log、/tmp/palsproxy-output-history-browser.log、/tmp/palsproxy-output-history-final.log。

已查看 subscription-output-history-zh-CN.png、subscription-output-history-en.png 与 subscription-history-demo-zh-CN.png。真实页面保留侧栏、双 P 标志、Neutral 和卡片层级；增加真实记录的比较口径，不照搬演示的示例成功。首次截图发现说明段落受全局 p margin 影响偏挤，改用 flex gap 保证条目与详情间距，再做浏览器检查。

最终检查、构建已通过，间距调整后的中英浏览器流程通过，手机截图已再次查看（/tmp/palsproxy-output-history-layout.log）。第一轮全量 388 项中 387 项通过，旧 0053 迁移用例遗漏后续 0060 升级导致保存失败；已补完整升级顺序并保留订阅、链接和未知变化断言，专项通过。最终完整回归 388 项通过，0 失败/跳过，日志 /tmp/palsproxy-output-history-tests-final.log。

## 后续范围

这是成功保存时的输出变化，不是订阅定时生成记录，更不是客户端下载历史。A4 自动任务授权、调度、独立生成结果、处理后变化展示及完整矩阵仍需贯通；A5–A8 范围不变，全计划不关闭。
