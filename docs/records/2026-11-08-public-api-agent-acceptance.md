# 公网API、Agent与订阅验收

2026-11-08；原计划49/55、88.5%保持，本记录仅签收实际通过的子流程。

- 正式站点：https://palsproxy.revol.one；最终部署945a6b3b-79dd-4ea1-8342-fed0865ec9d2。
- Owner正常GitHub重新验证后创建1天受限Key，11个scopes，无成员/站点/DNS管理。仅本轮新资源自动授权。秘密位于忽略目录work/deploy/acceptance-api.json，0600，不进入聊天、日志、Git。用户允许同类已授权限时测试凭据不重复确认。Key于11月9日20:02（Asia/Shanghai）到期，全部验收结束后撤销。
- 正式API能力/OpenAPI/授权资源读取200，成员接口403。机器ee67f001-7f44-4b9e-bcec-2d6c7bd9e694及节点e9180f21-1c41-432a-84cc-324ec09b4ef7完成真实配对、ACK/applied=desired=1、running。首次机器e1ead04e-faa1-4cb7-bcf2-c4adb7485eca的正式撤销使Agent自行退出，保留记录。
- 新建managed source遗漏Key资源授权导致订阅403：已按来源新建、写scope、allow_create及容量上限原子授权，绝不为已有来源补权。定向3文件18/18通过，包括容量失败全回滚。
- 同一受限Key创建Mihomo/sing-box/Surge订阅，各默认链接真实下载200；原始配置和私密链接仅在忽略目录。Surge没有可用原生客户端，不声明原生连通。
- 正式Agent SHA256 69f4a0b7e8a800b23b60da2dd02fbcb4fd80d4ba85b7bb08d1f1b67dd45da3d7，上传后匹配。sub2api非root只读隔离容器，53381 TCP/UDP；未修改既有sub2api/Caddy/Postgres/Redis/Watchtower、80/443、内核、SSH或防火墙。
- 官方Linux Mihomo v1.19.33压缩包SHA256 132f6f3edf9a65e62f04853aed3358472e0b2b7666daa8419edfa2ddf5bb6323，与GitHub正式release digest一致。真实订阅保持唯一SS节点及MATCH路由，无DIRECT回退。HTTPS trace出口5.223.87.185，64KiB下载；随后128KiB下载文件实际131072字节。第一次正式用量快照上传3757、下载78678字节，随后页面总量239138字节；实际用量证明流量进入Agent，不仅依赖同机出口IP。
- UDP DNS经Mihomo的nameserver代理组通过；DNS transaction 1234，rcode0、2条答案，53381 UDP NAT计数由0增加为1包112字节。测试DNS仅环回35402，混合代理仅环回35401。临时客户端批次结束停止，Agent保留继续验收。
- 正式浏览器显示真实曲线、采样表及流量增量，能展开精确数据表。截图/AX已观察；未伪造在线数。列表初次fresh，静置后正确显示观测过期；曲线刷新不等于列表刷新。时间滑块键盘操作后AX的50/100未改变，本次不据此声明键盘缩放通过。
- Mac同版本Mihomo及sing-box直连和本地代理诊断均遇到TLS/socket reset，UDP DNS超时；不得用Linux成功抹去。关联tcpdump包含Linux阳性控制但缺逐包时间，不足以确认Mac是否到达服务器；网络根因未定位。

集中检查：/tmp/palsproxy-public-batch-full.log记录812项、810通过、0失败、2跳过（两个可选原生环境校验）；/tmp/palsproxy-public-batch-check-final.log类型检查通过；/tmp/palsproxy-public-batch-build.log构建通过，只有依赖use client指令警告。未因文案重复全站回归；Agent源码本批未改，不重跑Go全包。

凭据/配置/诊断原件仅work/deploy私有忽略目录。首次直连失败、后续网络诊断和成功结果分别保留。仍待原DNS/ACME、SS2022安全探测、剩余协议客户端、脚本目标预算/启用及两原生bundle许可缺口；本批不代表首版整体完成。
