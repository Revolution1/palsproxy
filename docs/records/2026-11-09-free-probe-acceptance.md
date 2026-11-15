# 免费探测执行器验收

## 当前结论（2026-11-09）

用户明确授权本轮正式Worker经Quick Tunnel向自有sub2api执行器发送独立服务令牌与限时探测身份；原传输审批阻塞已解决。保持Workers Free，脚本始终关闭。注册仅测试SS80节点、每天最多12次，未传成员日常凭据或SS2022共享密钥。

真实链路已通过：正式API创建→Agent安装身份/ACK ready→Cloudflare Cron派发→HTTPS执行器→SS代理→固定204目标→持久回执→Agent身份清理。成功任务5fc3d479-066a-4247-8674-4209bc879eec，listener/handshake/egress均passed，延迟42ms，cleanup_pending最终false。同request_id重放返回同一结果，任务条数不变；另一任务bb348f25-e2d8-4dce-8a71-7b4a7e9a1edd取消后state=cancelled、cleanup_pending=false。健康API当时mode=active、overall=partial；只签收活跃探测，不冒称DNS/证书等所有层健康。

### 修复的真实问题

ProbeExecutor将原生fetch保存到实例属性后，以this.fetcher调用，Cloudflare真实运行时会因为调用receiver错误抛出TypeError。受控无生产绑定预览只请求同一执行器的未鉴权入口：对象方法失败(TypeError)，全局调用401，显式bind(globalThis)后401。原生异常文案不输出；不把illegal_invocation布尔false误称精确错误文本。

适配器现在绑定globalThis，注入fetch测试和正式Cron共用此路径。服务与适配器增加固定阶段、状态和任务ID日志；无URL、请求体、Authorization、节点/探测凭据或原始异常。新增3个安全/receiver回归用例，覆盖私密响应正文/异常不得出现在日志，以及保留全局receiver。对现有其他适配器的窄范围检查未发现相同直接存储模式，未扩大修改。

第一条任务等待Cron传播；官方说明变更可耗时最多15分钟，调度设置19:04:26Z创建，首次任务约19:11开始派发。前三次正式尝试失败(probe_result_unknown)且全部完成身份清理，保留记录不覆盖。阶段诊断及隧道计数证明失败发生在发出请求前的fetch；第三次已固定正确204目标仍失败，第四次只修复receiver后通过，形成对照。

初次选择的trace地址返回200，不符合执行器要求204的契约；已改固定https://cp.cloudflare.com/generate_204，DoH核实IPv4 104.16.133.229。未放宽目标、TLS或响应验证。原trace配置未实际执行成功，不能计作有效出口测试。公开鉴权401、节点白名单403、目标变更403、额外字段400，以及过期节点版本409均已验证。

### 验证与清理

- 定向探测与安全测试先21/21通过，receiver专项3/3通过；最终唯一全站815项，813通过/0失败/2可选原生环境跳过，471773ms。类型检查和前端构建通过。Agent代码未改，不重跑Go全包。
- Cron曾观察到outcome=ok且无CPU超限异常，cpuTime包含17/38/69/88ms等样本。Free存在偶发宽限，本次成功不证明持续负载都满足10ms；没有把网络耗时当CPU，也没有据此开启用户脚本或更换套餐。
- 独立PROBE_EXECUTOR_TOKEN已通过官方Cloudflare API删除；临时探测与Tunnel容器已停止/移除，远端令牌env和本地明文秘密文件已删除，仅保留撤销指纹。无生产绑定的比较预览和脱敏tail结束。正式配置恢复5分钟Cron、探测关闭、脚本关闭，测试注册表/回执证据保留。常驻Agent、SS80、Reality443继续运行。
- 正式最终版本4d6bc282-4132-480d-94b1-c66095d4ddeb。Worker entry.js本地dry-run与官方API下载SHA256一致：2c0d03d61c993ffb1a1e93772a0b8e8e71b79ed6f02b90f3d85f74be731dca4b；170个实际引用组件的告知归因刷新，原两项原生bundle许可缺口保留。远端WASM仍未字节核验。
- 正式最终列表为3个失败、1个成功、1个取消，全部cleanup_pending=false；没有待清理身份。由于临时入口按授权撤销，当前probe_enabled=false；这不删除已保存成功记录，也不代表已提供长期探测服务。稳定入口以后需独立配置，免费方案同样可用。

私密证据在work/deploy/probe-authorized-success.json、probe-free-cancel-result.json、probe-authorized-final-state.json、probe-authorized-node-health.json、fetch-receiver-preview-result-fixed.json和probe-service-revocation.json；秘密不写入文档。日志/tmp/palsproxy-probe-batch-full.log、probe-fetch-binding-tests.log、probe-fetch-binding-check.log、probe-batch-build.log、probe-batch-final-deploy.log。原A5.6的SS2022安全身份仍未通过，因此总49/55、88.5%保持；不把一次SS公网成功扩成全协议/全地域保证。

## 准备阶段历史（以下待授权状态已被上文覆盖）


2026-11-09，暂不升级Workers Paid，脚本继续关闭。采用正式Agent probe-serve及官方cloudflared2026.10.7临时Quick Tunnel，未改业务代码或引入产品依赖。发布二进制SHA256与GitHub正式digest一致：1f99fb518b83dec2ba8d870a7cc991d82a77e6196295a3d2754ba17ab9f91872。

执行器在sub2api只监听127.0.0.1:9791；注册表只允许测试SS80节点、固定HTTPS目标www.cloudflare.com/cdn-cgi/trace及已核实A记录104.16.123.96，预算12次/UTC日。非root、只读、cap-drop ALL/no-new-privileges；探测器0.25CPU/256MiB、隧道0.15CPU/256MiB。无SS2022共享密钥、无成员日常凭据。独立服务令牌只存本地/远端忽略私密路径0600及Workers秘密，不进入聊天、argv或日志。

已通过：正常TLS的公开入口无鉴权401；SSH内的本机执行器未知回执200、非注册节点403、更改目标403、额外字段400；正式面板过期节点版本409。边界请求使用合成用户名/密码，通过stdin提供curl鉴权配置，没有把令牌放入命令参数。

公网真实任务尚未创建。自动审批拒绝通过Quick Tunnel发送配置/服务令牌，理由为该传输路径缺少明确用户授权；没有改走间接调用绕过，而是暂停隧道并改为服务器本机验证。已向用户发出具体授权问题：仅正式Worker到自有sub2api临时执行器，独立服务令牌与限时探测身份，12次/日，验收后撤销，不含成员日常凭据或SS2022共享密钥。

临时配置曾部署18f59d73-f214-4607-910e-e9fff64c4932（一分钟定时，脚本关闭），未创建有效任务；之后恢复原配置和五分钟定时。恢复版本以/tmp/palsproxy-probe-free-restore.log为准。准备好的配置保存在work/deploy/wrangler-free-probe-prepared.jsonc，凭据另存0600路径。隧道在等待确认期间暂停，不把已搭好服务或边界通过当成端到端成功。

待授权后才验收：正式任务创建、Agent安装限时身份、定时派发、代理出口/延迟结果、真实清理ACK、原request_id恢复及取消/超时。SS2022仍禁用。同机探测位置不代表其他地域网络。当前原49/55、88.5%保持。无产品代码变更，不重复全站/Go回归。

恢复版本20b8eb05-3ad9-475f-8651-d0226096cc29。正式API复核probe_enabled=false、任务0、script_sdk_versions=[]；无真实任务残留。
