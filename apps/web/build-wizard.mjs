import { build } from "vite";
import tailwindcss from "@tailwindcss/vite";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";
import { webNotices } from "../../tools/web-notices.mts";

export async function buildWizard() {
  const path = (name) => fileURLToPath(new URL(name, import.meta.url));
  const result = await build({
    root: path("."),
    configFile: false,
    publicDir: false,
    logLevel: "error",
    resolve: { alias: { "@": path("src") } },
    define: { "process.env.NODE_ENV": JSON.stringify("production") },
    plugins: [tailwindcss()],
    build: {
      rolldownOptions: { output: { codeSplitting: false } },
      write: false,
      minify: true,
      lib: { entry: path("src/local-wizard.tsx"), formats: ["es"] },
    },
  });
  const asset = (type, data) => [type, gzipSync(data).toString("base64")];
  const { output } = Array.isArray(result) ? result[0] : result;
  const chunks = output.filter((x) => x.type === "chunk");
  if (chunks.length !== 1) throw Error("Expected a standalone wizard");
  return {
    "/wizard.js": asset("text/javascript", chunks[0].code),
    "/wizard.css": asset(
      "text/css",
      output.find((x) => x.fileName.endsWith(".css")).source,
    ),
    "/brand/palsproxy-mark.svg": asset(
      "image/svg+xml",
      readFileSync(path("public/brand/palsproxy-mark.svg")),
    ),
    "/licenses.txt": asset("text/plain; charset=utf-8", webNotices()),
  };
}
