# 无需用户介入的验收批次

2026-11-08；原49/55、88.5%保持。本批没有请求新的凭据或付费升级，没有提交/推送。

## 已完成

1. 新增固定fixture远端预览入口apps/worker/test/integration/quickjs-cloud-budget.ts，不属于生产入口；不带DB/秘密、不接受上传代码，所有脚本和节点数据均为合成。复用正式QuickJS适配器及同一WASM，15次请求全部按预期结束。含1000节点合法输出、调用/模块/序列化死循环、堆耗尽、未完成Promise、过大输出、禁止导入、凭据/宿主API不可见、跨次状态不复用，以及每次失败后正常恢复。
2. 正式API上传JSON模板57ebad10-fc91-4a6c-9258-c8ecb582983c；对实际托管来源试运行1节点，创建订阅5eb777ac-c306-4247-843e-b137bd48e577并启用默认链接。下载200/530字节，log-level=error及DOMAIN-SUFFIX拒绝规则实际存在；此流程不依赖JavaScript执行。原始输出/私密URL只存忽略目录。
3. 修复真实页面低流量展示：保留近似小数速率，不先按B/s截断；Intl有效数字处理提示和纵轴，宽76px避免长小数裁切。精确区间字节仍在原数据表。正式六小时曲线可见0.00494、0.003、0.0015等刻度；Brush方向键从实际aria-valuenow=81移动至82.84697508896797且时间刻度改变，补足上一批未确认的键盘证据。截图在本地wo/public-machine-monitor-fixed.png。
4. 正式当前版本e5906b1c-1e04-4c14-88c9-22a3f3e8d03e，deployment b3ecca80-d82c-4b5c-9b06-39c5be3f63ec、100%。Worker entry.js 3432920字节，SHA256 0a37a98e5e25cded2da8f30d3241d8482213dd58e33f805e8692c58ba7e1033f，与本地dry-run一致；远端WASM作为非File文本字段返回，未声称其字节核验。60个公网静态文件SHA一致。技术归因已刷新docs/third-party-sources/release-artifact-provenance.json与release-public-static-assets.json，旧快照保存在忽略目录。
5. 170个实际引用组件均有告知原文；实际Worker/前端/Agent不引用sharp。工作区包含两版sharp，分别来自Miniflare4、Wrangler所用Miniflare5和品牌导出工具，未为绕过许可检查删除依赖或伪造原文。离线核对309版本/509原文指纹一致，两个原生bundle仍完整报告partial。

## 已明确的环境边界

- 最初“先开正式脚本再验证”被自动审批拒绝，未执行；随后改无正式绑定的远端预览，15项通过后才提交正式受限配置。此时供应商返回100328：Free不能设置自定义CPU限额。SDK确认原945版本仍100%；本地配置恢复原开关/移除CPU字段，后续仅图表修复部署为e590，正式SCRIPT_EXECUTION_ENABLED=false。
- Cloudflare官方Free CPU为每HTTP请求10ms，预览经过不代表此限额下的生产可用性；没有把网络耗时当CPU、没有换套餐。现有QuickJS8MiB堆/128KiB栈/32MiB最大WASM memory/1000次中断和1000作业数仍是应用约束，毫秒预算尚未证明。参考[平台限制](https://developers.cloudflare.com/workers/platform/limits/)。
- Mac到测试IP的实际路由是utun4；默认物理接口en7。两官方客户端单独配置interface-name/bind_interface，不修改系统路由/代理，仍失败并有网络超时。不能仅凭TUN存在就认定全部根因。
- 无生产绑定的Cloudflare预览发起固定自有端点对照：22端口成功（861ms），53381超时（5113ms）。主机INPUT ACCEPT、UFW inactive，Docker NAT及过滤规则允许53381 TCP/UDP，ss显示双栈公开监听；已知Linux同机代理成功。外部端口路径仍待基础设施核对，不能声称防火墙已确认根因，更未执行修改。
- 原probe VLESS/WS间歇项此前已有100次单项、50轮矩阵通过及压力历史，不能靠再次成功认定根治，本批不重复压力测试。Surge原生、Linux Brutal正向模块、SS2022探测密钥、DNS/CA及两原生bundle告知仍保留。

## 检查与清理

- /tmp/palsproxy-independent-full.log：812项，810通过、0失败、2跳过（可选原生环境），489338ms；只跑一套。
- /tmp/palsproxy-independent-check-complete.log：最终类型通过。初次检查时预览fixture误带cloudflare:sockets类型失败；该临时网络探针已移到忽略目录的独立wrapper，生产/可跟踪脚本fixture无此导入，最终检查恢复通过。保留首次日志。
- /tmp/palsproxy-independent-build.log：构建通过；仅现有依赖use client指令警告。
- /tmp/palsproxy-independent-license-check.log：退出1，仅两项已知原生bundle，未计作全绿。
- 私密结果work/deploy/script-cloud-budget-results.json、cloudflare-port-comparison.json、public-template-acceptance.json及active-script-budget-version.json；不复制原始凭据到文档。
- 远端预览进程已停止，计时字段白名单tail已自动结束，无持久observability。正式Agent仍用于后续验收，既有五个服务未改。临时API Key未扩权，仍按原一日期限及结束撤销规则。
