import { smartRoutingV1 } from "./smart-routing-v1.ts";
import { smartRoutingV3 } from "./smart-routing-v3.ts";
import { smartRoutingV4 } from "./smart-routing-v4.ts";
import { smartRoutingV2 } from "./smart-routing-v2.ts";
import { officialRouting, builtinRecipeSchema, z } from "@palsproxy/contracts";
/** Published versions are immutable. Add a version; never edit existing code in place. */
export const builtinRecipes = z
  .object({ items: z.array(builtinRecipeSchema) })
  .parse({
    items: [
      ...[
        { version: 1, source: smartRoutingV1 },
        { version: 2, source: smartRoutingV2 },
        { version: 3, source: smartRoutingV3 },
        { version: officialRouting.version, source: smartRoutingV4 },
      ].map(({ version, source }) => ({
        slug: officialRouting.slug,
        version,
        name: { "zh-CN": "智能分流", en: "Smart routing" },
        description: {
          "zh-CN": "官方默认脚本，按节点地区和服务选择出口。可直接配置地区。个人副本使用 Mihomo 脚本接口，需开启隔离执行。",
          en: "Official default script. Select regions by service or copy it for Mihomo. Personal copies require isolated script execution.",
        },
        bundle: {
          sdk_version: "1", target: "clash-meta",
          payload: { kind: "script", language: "javascript", source,
            parameterDefinitions: Object.fromEntries(
              (version < 4 ? officialRouting.originalServices : officialRouting.services).map(key =>
                [key, { label: key, type: "string", minLength: 2, maxLength: 2,
                  enum: [...(version < 4 ? officialRouting.originalRegions : officialRouting.regions)] }]),
            ),
          },
        },
      })),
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
      {
        slug: "select-all",
        version: 2,
        name: { "zh-CN": "全部节点手动选择", en: "Select from all nodes" },
        description: {
          "zh-CN": "把所选来源的节点放入手动选择组。可调整客户端本地端口，适合学习 YAML 参数绑定。",
          en: "Choose from all selected nodes in one group. Learn how a YAML parameter controls the local client port.",
        },
        bundle: {
          sdk_version: "1", target: "clash-meta",
          payload: {
            kind: "template", format: "yaml",
            description: { "zh-CN": "在客户端手动选择出口，所有流量都走该组。", en: "Choose one exit for all traffic in the client." },
            parameterDefinitions: {
              port: {
                label: { "zh-CN": "本地端口", en: "Local port" }, type: "number", integer: true,
                minimum: 1, maximum: 65535, default: 7890,
                description: { "zh-CN": "客户端的 HTTP 和 SOCKS 共用此端口。若已被占用，可改为 7891。", en: "Shared HTTP and SOCKS port on your device. Try 7891 if busy." },
              },
            },
            source: `schema_version: 1
base:
  allow-lan: false
  log-level: info

# port 来自方案设置，默认 7890。Use the port parameter from plan settings.
parameter_bindings:
  mixed-port: port

# nodes 只包含已选且可用的节点。Offer the selected nodes in a single group.
groups:
  - id: all
    name: PalsProxy
    type: select
    members:
      - kind: nodes

# MATCH 放在最后，指向上面的组。Send remaining traffic to the group above.
rules:
  - type: MATCH
    policy: {kind: group, id: all}
`,
          },
        },
      },
      {
        slug: "script-layout", version: 2,
        name: { "zh-CN": "脚本结果客户端模板", en: "Client template for script output" },
        description: {
          "zh-CN": "开发示例。搭配脚本试运行，查看如何保留脚本输出并添加客户端设置。不能直接应用到订阅。",
          en: "Developer example. Test with a script to add client settings to its output. Preview only.",
        },
        bundle: {
          sdk_version: "1", target: "clash-meta",
          payload: {
            kind: "template", format: "yaml",
            description: { "zh-CN": "选择一个脚本后再试运行。", en: "Select a script before testing." },
            source: `# 版本 2 接收脚本输出。Schema 2 consumes the selected script's output.
schema_version: 2
base:
  mixed-port: 7890
  allow-lan: false
  log-level: info

# 保留脚本生成的节点、组和规则。Keep all three parts of the script result.
bindings:
  nodes: script.nodes
  groups: script.groups
  rules: script.rules
`,
          },
        },
      },
      {
        slug: "name-filter", version: 2,
        name: { "zh-CN": "按名称筛选节点", en: "Filter nodes by name" },
        description: {
          "zh-CN": "只保留名称包含关键词的节点。复制后可填 Tokyo 试运行，查看哪些节点被保留。",
          en: "Keep nodes that contain a keyword. Copy this script and try Tokyo to see which nodes remain.",
        },
        bundle: {
          sdk_version: "1", target: "clash-meta",
          payload: {
            kind: "script", language: "javascript",
            description: { "zh-CN": "按名称筛选节点，再从匹配的节点中手动选择出口。", en: "Filter by name, then choose an exit from the matches." },
            parameterDefinitions: {
              keyword: {
                type: "string", label: { "zh-CN": "名称关键词", en: "Keyword" }, default: "", maxLength: 80,
                description: { "zh-CN": "区分大小写，例如 Tokyo。留空保留全部。没有匹配时请更换关键词。", en: "Case-sensitive, e.g. Tokyo. Leave blank for all nodes. Try another keyword if none match." },
              },
            },
            source: `export default function (ctx) {
  // 关键词来自方案设置。An empty keyword matches every name.
  const nodes = ctx.nodes.filter(node => node.name.includes(ctx.params.keyword));

  // 保留原节点引用。Reuse the selected node references in the group.
  return {
    sdk_version: "1",
    target: "clash-meta",
    nodes: nodes.map(node => ({ ref: node.ref })),
    groups: [{
      id: "selected", name: "Selected", type: "select",
      members: nodes.map(node => ({ kind: "node", ref: node.ref }))
    }],
    // 其余请求使用此组。Route remaining requests through the group.
    rules: [{ type: "MATCH", policy: { kind: "group", id: "selected" } }]
  };
}
`,
          },
        },
      },
    ],
  });
