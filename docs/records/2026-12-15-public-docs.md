# 公开文档与 Skill 复核

从 [README](../../README.md) 分别检查加入站点、搭建站点、通过 API 管理订阅的入口。对照根模板、部署工具和 OpenAPI，修正表单中残留的 D1 说明、旧权限范围、过时的接口草案与安装步骤。仓库链接在导出时按白名单转换为下载包内的相对路径，未随包交付的资料保留名称。

- 本地执行 PostgreSQL 迁移计划，最后一项为 0098，RPC 为 palsproxy_identity_v1。未写入数据库。
- 按 [API 指南](../agent-api-design.md)只读访问生产 capabilities 与 OpenAPI，均返回 HTTP 200。此次未调用成员写接口。
- 重建业务 Skill，运行部署配置和下载包测试。使用隔离夹具验证脚本试运行、YAML 模板和配置预览。未在新云账号执行一键安装，未发布本批改动。
