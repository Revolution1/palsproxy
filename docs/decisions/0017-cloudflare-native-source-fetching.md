# ADR0017：容器抓取方案已撤回

**2026-11-13用户否决过度设计：停止容器路线与复验，转向Workers原生fetch的最小实现。此前一次实验已清理；待确认的追加实验请求取消。固定IP不再是产品硬性前提，当前约束见[统一约束](../project-constraints.md)。以下全部为历史方案与实验依据，不是当前开发要求。**

状态：2026-11-13复核；用户批准的一次隔离实验已执行并清理，11个任务10通过、1超时错误分类失败、2未执行。修复及Go全包、本地镜像通过，额外云端复验尚未授权。长期架构尚未采纳，不改变默认部署。见[实验记录](../records/2026-11-13-cloudflare-source-container-experiment.md)。决策入口为[统一约束](../project-constraints.md)。数据库的PG预览与本决策分开：本批站点/Key/审计/公告已验证，不代表来源和订阅已迁移。

## 历史方案要求（已被上方决定替代）

来源抓取、调度与授权必须留在Cloudflare；默认不依赖sub2api、个人电脑或外置Go服务。保留现有完整URL来源目标：任意正常公网HTTPS域名（包括Cloudflare代理站点）、全部DNS答案过滤、实际连接固定到批准IP、原域名Host/SNI/证书验证、每次重定向重新检查、跨源移除上游凭据、压缩前后各1MiB、超时、并发/日额度及失败恢复。

## 当前代码与本次官方复核

现`adapters/source-fetch.ts`仍要求外置SOURCE_FETCHER_URL/TOKEN，Go internal/fetcher已有上述防护和测试；[ADR0005](0005-controlled-source-fetching.md)已明确其外置长期部署选择失效。本次没有启用该旧依赖，也没有用先查DNS再普通fetch冒充连接地址固定。

2026-11-13核对的官方限制：

- [Workers TCP sockets](https://developers.cloudflare.com/workers/runtime-apis/tcp-sockets/#considerations)仍明确阻止向Cloudflare IP范围连接。故仅用固定IP的原生socket不能覆盖全部既定公网HTTPS来源；本文没有把这一事实扩大为所有Free设计均已证明不可能。
- [Workers node:http](https://developers.cloudflare.com/workers/runtime-apis/nodejs/http/)是fetch包装，不支持createConnection或lookup，不能原样照搬Node的自定义拨号/解析器。
- 普通fetch与同zone范围的[resolveOverride](https://developers.cloudflare.com/workers/runtime-apis/request/)尚未证明能对任意第三方域名满足既定DNS固定与TLS语义；不能在生产静默退回该路径。没有基于未实测的TLS覆写或内部API承诺支持。
- [Cloudflare Containers](https://developers.cloudflare.com/containers/)可在Cloudflare内按需运行现有Go标准HTTP/TLS抓取器并休眠，是待验证候选；[计费](https://developers.cloudflare.com/containers/platform/pricing/)仅Workers Paid可用，Free无额度。它不是已接受的默认架构，不能把当前Paid测试账户变成首版必须付费的默认产品承诺。

## 可供决定的下一次隔离实验

拟仅做一次Cloudflare内的适配验证，不部署正式站点、不接真实私人订阅、不部署长期服务：

1. 独立临时Worker/DO/容器，最多1个lite实例（256MiB、1/16 vCPU、2GB磁盘）；仅固定受控测试用例，不公开通用抓取接口。
2. 复用现有Go抓取器，不重写HTTP/TLS；由内部binding调用，保留独立认证和边界校验，不转发浏览器Cookie/API凭据。
3. 最多20次抓取；包含普通域名、Cloudflare前置域名、重定向、SSRF拒绝、敏感头跨源移除、大小/超时及凭据撤回。测试URL和凭据使用合成夹具，不接触其他实例数据。
4. 实例无任务即休眠；实验主动期限10分钟，结束显式停止并删除本轮资源，现场确认不存在。平台没有在此声明费用硬封顶；启动、停止传播和账户其他用量会影响账单。
5. 输出冷启动/HTTP时延、实际CPU/内存/磁盘/egress及DO成本、恢复/清理证据，再判断是否值得提供显式可选的Paid抓取方式。实验成功不能关闭默认Free缺口，不能扩大成长期部署授权。

按2026-11-13价格、假定上述lite连续活动600秒且当月包含量均已用尽，内存约$0.000375、磁盘$0.000084、按满额1/16 vCPU计算CPU约$0.000750，资源费用合计约$0.001209；另计网络、Workers/DO及日志。20次各1MiB响应约20MiB流量，地域/实际方向决定网络费用。以上为估算而非平台账单或开支保证。Paid当前包含25GiB-hours内存、375vCPU-minutes、200GB-hours磁盘，与账户其他容器共享，不能保证本轮免费。

本次实验已获用户单独确认，仅按上述范围执行，不把容器写入默认配置。Free-only方案、PG来源数据访问、来源授权和Agent等其他适配依然是独立待做项；不为获得本实验许可宣称它们已经完成。
