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

// YAML sees a whole routing rule as one scalar. Split its fields for display
// while leaving comments outside the quotes to the standard YAML grammar.
hljs.registerLanguage("routing-yaml", (h) => ({
  contains: [
    ...[
      [/'/, /(?:[^'\r\n]|'')*/],
      [/"/, /(?:[^"\\\r\n]|\\.)*/],
      [/(?=[A-Z])/, /[^\r\n]*?(?=[ \t]#|$)/],
    ].map(([open, outlet]) => ({
      match: [
        /^[ \t]*-[ \t]+/,
        open,
        /(?:DOMAIN-SUFFIX|DOMAIN|IP-CIDR6?|GEOIP|MATCH)/,
        /[ \t]*,[ \t]*/,
        /(?:[^,\s]+[ \t]*,)?/,
        outlet,
        /['"]?/,
      ],
      scope: {
        1: "bullet",
        2: "string",
        3: "title",
        5: "string",
        6: "name",
        7: "string",
      },
    })),
    ...(yaml(h).contains ?? []),
  ],
}));

export default function HighlightedCode({
  language,
  code,
}: {
  language: string;
  code: string;
}) {
  const name = language.toLowerCase();
  const selected = name.startsWith("json")
    ? "json"
    : ["conf", "yaml", "routing-yaml"].includes(name)
      ? name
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
