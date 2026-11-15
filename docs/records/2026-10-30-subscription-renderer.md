# 内置订阅输出器基础

本轮新增 packages/subscriptions/src/render.ts，使用已有 yaml 库序列化结构化配置；不是字符串拼接模板，也不执行用户代码。当前仅内部函数，尚未连接 HTTP 下载或更新客户端能力声明。

输入是携带 source_id/node_id 的已校验 SS/Trojan 节点。调用者仍必须在交付字节前完成来源授权、订阅令牌验证和名额准入；此纯函数不能作为授权边界。输出使用单个选择组和明确的 MATCH 规则，不添加 DIRECT 回退、远程 provider 或跳过 TLS 校验。

两个完整 UUID 使用紧凑无损编码形成节点名，显示部分截短；身份在排序和来源裁剪后保持稳定，不因同名节点发生策略引用冲突。空输入、重复引用、非法连接字段或超过 1 MiB 的结果拒绝输出，错误不回显输入凭证。

字段参考官方 [Shadowsocks](https://wiki.metacubex.one/en/config/proxies/ss/) 与 [Trojan](https://wiki.metacubex.one/en/config/proxies/trojan/) 文档。测试检查特殊密码的 YAML 序列化边界、TLS、同名节点、稳定名称、裁剪后的组引用和安全失败，并通过已有导入器回读配置。回读检查发现初始名称过长，已改为紧凑编码。

类型检查和构建通过，完整测试结果见本轮执行记录。尚未安装/运行真实 Mihomo 客户端，因此不能宣称已完成客户端兼容验收。订阅 CRUD、稳定令牌链接、下载准入、required 来源规则、节点选择和页面仍待接入；完整初版目标继续进行。
