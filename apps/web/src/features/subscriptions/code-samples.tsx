import { lazy, Suspense } from "react";
const HighlightedCode = lazy(() => import("./highlighted-code"));
import type { Profile } from "../../demo/store";
export function ReadonlyCode({
  language,
  code,
}: {
  language: string;
  code: string;
}) {
  return (
    <div className="readonly-code">
      <div className="row between">
        <strong>{language} · 只读</strong>
        <span>示意代码，不含凭证</span>
      </div>
      <pre>
        <Suspense fallback={<code>{code}</code>}>
          <HighlightedCode language={language} code={code} />
        </Suspense>
      </pre>
    </div>
  );
}
export const scriptSample =
  '// JavaScript 处理示例；不是当前订阅正在执行的脚本\nexport default function selectNodes(nodes) {\n  return nodes.filter(node => node.region === "日本");\n}\n';
export const templateSample =
  "# Clash 配置结构示意；节点由生成器填充\nmode: rule\nproxies: []\nproxy-groups: []\nrules: []\n";
export function OutputPreview({ profile }: { profile: Profile }) {
  const summaries = (profile.releasedNodes ?? []).map((n) => ({
    name: n.name,
    protocol: n.protocol,
    source: n.sourceName,
  }));
  // An explicit diagnostic schema, never presented as a valid client configuration.
  return (
    <>
      <p className="hint">
        真实序列化尚未接入。下面是生成结果的 JSON
        节点摘要，不是可导入客户端的配置。
        {profile.target.includes("Clash")
          ? "实际 Clash 配置将使用 YAML。"
          : profile.target === "sing-box"
            ? "实际 sing-box 配置将使用 JSON。"
            : "实际输出格式由对应客户端适配器决定。"}
      </p>
      <ReadonlyCode
        language="JSON · 结果摘要"
        code={JSON.stringify(
          { demo: true, target: profile.target, nodes: summaries },
          null,
          2,
        )}
      />
    </>
  );
}
