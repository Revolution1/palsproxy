import hljs from "highlight.js/lib/core";
import javascript from "highlight.js/lib/languages/javascript";
import yaml from "highlight.js/lib/languages/yaml";
import ini from "highlight.js/lib/languages/ini";
import json from "highlight.js/lib/languages/json";
import "highlight.js/styles/github.css";
hljs.registerLanguage("javascript", javascript);
hljs.registerLanguage("yaml", yaml);
hljs.registerLanguage("json", json);
hljs.registerLanguage("conf", ini);
export default function HighlightedCode({
  language,
  code,
}: {
  language: string;
  code: string;
}) {
  const selected =
    language.toLowerCase() === "conf"
      ? "conf"
      : language.toLowerCase().startsWith("json")
        ? "json"
        : language.toLowerCase() === "yaml"
          ? "yaml"
          : "javascript";
  let displayed = code;
  if (selected === "json") {
    try {
      displayed = JSON.stringify(JSON.parse(code), null, 2);
    } catch {
      // Keep incomplete snippets readable as supplied.
    }
  }
  // highlight.js escapes source text; only its generated markup is rendered.
  return (
    <code
      dangerouslySetInnerHTML={{
        __html: hljs.highlight(displayed, {
          language: selected,
          ignoreIllegals: true,
        }).value,
      }}
    />
  );
}
