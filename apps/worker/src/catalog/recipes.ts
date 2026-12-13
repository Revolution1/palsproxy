import { smartRoutingV1 } from "./smart-routing-v1.ts";
import { officialRouting, builtinRecipeSchema, z } from "@palsproxy/contracts";
/** Published versions are immutable. Add a version; never edit existing code in place. */
export const builtinRecipes = z
  .object({ items: z.array(builtinRecipeSchema) })
  .parse({
    items: [
      {
        slug: officialRouting.slug,
        version: officialRouting.version,
        name: { "zh-CN": "智能分流", en: "Smart routing" },
        description: {
          "zh-CN": "官方默认脚本，按节点地区和服务选择出口。可直接配置地区。个人副本使用 Mihomo 脚本接口，需开启隔离执行。",
          en: "Official default script. Select regions by service or copy it for Mihomo. Personal copies require isolated script execution.",
        },
        bundle: {
          sdk_version: "1", target: "clash-meta",
          payload: { kind: "script", language: "javascript", source: smartRoutingV1,
            parameterDefinitions: Object.fromEntries(
              officialRouting.services.map(key =>
                [key, { label: key, type: "string", minLength: 2, maxLength: 2,
                  enum: [...officialRouting.regions] }]),
            ),
          },
        },
      },
{"slug":"script-layout","version":1,"name":{"zh-CN":"脚本结果客户端模板","en":"Client template for script output"},"description":{"zh-CN":"必须搭配处理脚本使用；保留脚本生成的节点、分组和规则，并设置客户端端口与日志级别。","en":"Requires a processing script. Keep its nodes, groups and rules while configuring the client port and log level."},"bundle":{"sdk_version":"1","target":"clash-meta","payload":{"kind":"template","format":"json","source":"{\n  \"schema_version\": 2,\n  \"base\": {\n    \"mixed-port\": 7890,\n    \"allow-lan\": false,\n    \"log-level\": \"info\"\n  },\n  \"bindings\": {\n    \"nodes\": \"script.nodes\",\n    \"groups\": \"script.groups\",\n    \"rules\": \"script.rules\"\n  }\n}"}}},
      {
        slug: "select-all",
        version: 1,
        name: { "zh-CN": "全部节点手动选择", en: "Select from all nodes" },
        description: {
          "zh-CN":
            "将已授权的候选节点放入一个手动选择组，剩余请求交给该组。独立使用，不能与处理脚本组合。",
          en: "Place authorized candidate nodes in one manual selection group and route remaining requests to it. Use on its own; it cannot be combined with a processing script.",
        },
        bundle: {
          sdk_version: "1",
          target: "clash-meta",
          payload: {
            kind: "template",
            format: "json",
            source: JSON.stringify(
              {
                schema_version: 1,
                base: {
                  "mixed-port": 7890,
                  "allow-lan": false,
                  "log-level": "info",
                },
                groups: [
                  {
                    id: "all",
                    name: "PalsProxy",
                    type: "select",
                    members: [{ kind: "nodes" }],
                  },
                ],
                rules: [
                  { type: "MATCH", policy: { kind: "group", id: "all" } },
                ],
              },
              null,
              2,
            ),
          },
        },
      },
      {
        slug: "name-filter",
        version: 1,
        name: { "zh-CN": "按名称筛选节点", en: "Filter nodes by name" },
        description: {
          "zh-CN":
            "保留名称包含关键词的节点，区分大小写；留空保留全部。没有匹配时试运行会报告无可用节点，不会自动应用。",
          en: "Keep nodes whose names contain the case-sensitive keyword. Empty keeps all nodes. No matches fail validation; testing never applies changes.",
        },
        bundle: {
          sdk_version: "1",
          target: "clash-meta",
          payload: {
            kind: "script",
            language: "javascript",
            parameterDefinitions: {
              keyword: {
                type: "string",
                label: "keyword",
                default: "",
                maxLength: 80,
              },
            },
            source:
              'export default function (ctx) {\n  const nodes = ctx.nodes.filter(node => node.name.includes(ctx.params.keyword));\n  return {\n    sdk_version: "1",\n    target: "clash-meta",\n    nodes: nodes.map(node => ({ ref: node.ref })),\n    groups: [{ id: "selected", name: "Selected", type: "select",\n      members: nodes.map(node => ({ kind: "node", ref: node.ref })) }],\n    rules: [{ type: "MATCH", policy: { kind: "group", id: "selected" } }]\n  };\n}\n',
          },
        },
      },
    ],
  });
