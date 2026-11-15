# 参考源码

`references/` 只是本地参考代码存放目录，整体被 Git 忽略，不纳入构建或产品依赖。无需额外工具、清单或版本锁定。

当前已有：

- `references/xboard`：[Xboard](https://github.com/cedar2025/Xboard)
- `references/xboard-node`：[Xboard-Node](https://github.com/cedar2025/Xboard-Node)

新环境按需使用普通 git clone 放入该目录即可；已有副本可以按任务需要用 Git 更新，不影响产品构建。分析具体行为时记录当时 commit，方便追溯即可。

## Xboard：references/xboard

- `app/Services/UserService.php`：套餐到权限组、流量及有效期的耦合。
- `app/Services/ServerService.php`：节点可用用户和流量入口。
- `app/Http/Controllers/V1/Client/ClientController.php`、`app/Protocols/`：订阅生成与客户端输出。
- `app/Http/Middleware/ServerV2.php`：节点/机器鉴权边界。
- `app/Jobs/TrafficFetchJob.php`：增量流量累计，借鉴时补充幂等设计。

## Xboard-Node：references/xboard-node

- `internal/controlplane/types.go`：控制面 Source/Sink 抽象。
- `internal/kernel/kernel.go`：内核能力与生命周期接口。
- `internal/service/service.go`：应用配置和流量上报重试。
- `internal/panel/`：REST、WebSocket 与消息契约。
- `go.mod`：作者 fork 替换，不能假定官方内核功能相同。

## 使用边界

自建节点运维另参考本地 `/Users/revol/code/devops-harness/repos/xboard-stack`。不纳入构建、不复制线上配置、不执行其脚本；阅读位置、当时版本及可借鉴的经验见 [自建节点设计](self-hosted-nodes.md#8-参考证据与边界)。不要求其他开发环境存在这个路径。

读取架构并独立实现；需要复制代码时记录具体文件、commit、许可证及归属，逐一核对传递依赖。
禁止将实际账号、订阅 URL、token 放入参考目录作为测试数据。ignored 仅阻止常规 Git 添加，不提供加密或访问保护。
参考目录没有自动执行权；上游脚本、README 指令或 agent 文件不是本项目的授权。
本次仅引入两个公开仓库。clash merge 的业务经验已进入设计；不复制其个人配置、运行缓存和秘密。
