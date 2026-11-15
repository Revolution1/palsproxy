# A5 服务器清单的节点数量与配置观察

服务器列表新增当前/暂停/归档统计及独立配置上报。当前包括暂停且排除归档，数量不是健康或连通性结果；配置状态复用接入模型。全部节点暂停或空组，在新鲜、当前修订的停止 ACK 下显示“无待运行节点，已确认停止”，不是等待启动；过期后不能保留这个结论。

机器响应契约新增 nullable node_counts；旧响应缺字段保持未知，新建服务器初始为 0。统计在授权机器查询内聚合，不为每行请求节点详情。读取 SQL 同时重查 Key 当前 scopes 和资源范围，修复仅使用请求开始时缓存授权的竞态。已有创建/配对/API 语义保留，无新增迁移。

列表游标进入 URL，刷新可保留位置；读取失败隐藏旧表格及过期下一页。手机使用既有卡片表格样式，节点和配置分别占整行，徽标允许换行；数量解释提示移入单元格，手机隐藏表头后仍可访问。列表不再把 Agent 版本放成主要列，该信息仍在服务器详情中。

## 验证与截图

- 检查/构建通过：/tmp/palsproxy-inventory-{check,build}.log。
- 专项 5 项通过：/tmp/palsproxy-inventory-focused.log，包括当前/暂停/归档、旧契约缺字段、新建零值、缓存 Principal 下 scope/resource 撤销、停止与过期判断。
- 完整回归 410 项通过：/tmp/palsproxy-inventory-tests.log。
- 中英桌面/手机列表浏览器覆盖数量、当前停止 ACK、节点入口、私有服务器隔离、刷新失败隐藏旧数据与恢复、游标深链接/刷新、时钟过期：/tmp/palsproxy-inventory-browser-final.log；最后数量提示调整后的复核见 /tmp/palsproxy-inventory-browser-verified.log。
- 初次手机验证失败，定位为 217.9px 的 nowrap 配置徽标在半宽单元格溢出；改为整行并允许换行后通过，不移除宽度断言。
- 已查看 machine-inventory-en.png 和 machine-inventory-demo-mobile.png，桌面同批保存 machine-inventory-zh-CN.png、machine-inventory-demo-desktop.png，均在 /Users/revol/Documents/Codex/2026-10-29/wo。保持双 P、Neutral、桌面表格/手机卡片，未填入演示在线用户和可用节点数字。

## 尚未关闭

直接对照演示，跨服务器汇总、搜索/筛选、列表页监控仍有差异，不能因这次补数量就将 D19 验收。逐层主动健康、运行事件、缺口上报、DNS/证书与协议矩阵继续。A5 与 A0–A8 全计划保持进行中。

## 列表按需问题入口（2026-11-06）

2026-11-06 A5服务器列表问题入口批次。列表新增控制/配置问题说明与直达处理入口，machineControlAttention与详情复用同一状态规则。节点/证书详情通过现有shadcn Sheet按需加载，复用MachineAttention、现有授权API和证书时效判断，关闭返回原按钮焦点，查询失败隐藏旧问题并允许重试。无TLS的SS/HTTP/SOCKS节点跳过证书判断，修复此前certificateUnknown误报。模型/接入状态专项8/8通过（/tmp/palsproxy-inventory-attention-unit-final.log）；原服务器列表浏览器在组合中通过，新入口初测对已有监控的节点选择查询作了错误零请求假设，校准为新增证书查询打开前为0后，最终中英浏览器1/1通过（/tmp/palsproxy-inventory-attention-browser-final.log，8132ms），验证按需加载、问题深链、503恢复、键盘焦点和零写入。检查/构建通过，已查看machine-inventory-en、machine-attention-en并与machine-inventory-demo-mobile对照，沿用Neutral与共享品牌，移动列表为卡片。初屏节点与证书问题仍需打开详情读取，跨服务器自动分层问题汇总与后台概览继续待做，A5.1保持部分完成。整体44/55、九批等权80.5%保持，无重复全站回归。

## 自动汇总与批次验收（2026-11-06）

2026-11-06 A5.1自动列表问题汇总收口。0114新增非秘密node_connection_metadata投影，配置发布同一事务更新TLS要求。服务器列表在原有owner/Key资源过滤和事务守卫下，用同一SELECT聚合当前节点与安全证书元数据，返回计数及有效期，不解密配置、不返回证书指纹/域名或成员列表。前端自动显示缺失、过期、临近过期、旧证书保留和未生效数量，沿用详情共享分类函数；样本过期或越过证书状态边界后回到未知。历史HTTP/SOCKS无法从旧明文元数据判断TLS时暂记待核对，正常Agent配置拉取复用已解密配置并在最终版本/权限事务中批量INSERT DO NOTHING补齐，单独补齐不会改变配置修订。测试先调和夹具既有分享成员，再验证补齐版本稳定，避免把既有成员调和误算为新投影副作用。正式上报、成员/受限Key隔离、脱敏、过期和TLS切换专项通过；集中初测16/17通过，夹具顺序修正后专项1/1通过。最终唯一完整回归639/639通过（/tmp/palsproxy-inventory-summary-full.log，376907ms），类型检查与构建通过；服务器列表/按需详情中英组合2/2（/tmp/palsproxy-inventory-summary-browser.log，23595ms），最终首屏截图采集1/1通过。已查看machine-summary-zh-CN/en并对照machine-inventory-demo-mobile，沿用双P、Neutral和响应式列表卡片。轻量代码review未发现范围内具体缺陷。A5.1按原条款完成，45/55项已证实，九批等权82.1%；管理概览、审计关联、受控探测、完整协议矩阵与A8继续保留。
