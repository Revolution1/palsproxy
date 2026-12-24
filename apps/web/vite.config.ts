import { browserSQL, installerPath } from "../../tools/browser-install.mts";
import { openAPIAssets } from "../../tools/openapi-assets.mts";
import { webNotices } from "../../tools/web-notices.mts";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";
import tailwindcss from "@tailwindcss/vite";
import { buildInfo } from "../../tools/release.mts";

const release = {
  ...buildInfo(process.env.VITE_BUNDLED_AGENT === "1"),
  built_at: new Date().toISOString(),
};
export default defineConfig({
  define: { __PP_BUILD__: JSON.stringify(release) },
  resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
  build: {
    rolldownOptions: {
      output: {
        codeSplitting: {
          includeDependenciesRecursively: false,
          groups: [{ name: "icons", test: /lucide-react/ }],
        },
      },
    },
  },
  plugins: [
    tailwindcss(),
    {
      name: "palsproxy-release",
      generateBundle() {
        this.emitFile({ type: "asset", fileName: installerPath, source: browserSQL() });
        for (const asset of openAPIAssets()) this.emitFile(asset);
        this.emitFile({ type: "asset", fileName: "licenses.txt", source: webNotices() });
        this.emitFile({
          type: "asset",
          fileName: "release.json",
          source: JSON.stringify(release) + "\n",
        });
      },
    },
  ],
  server: { host: "127.0.0.1", proxy: { "/api": "http://localhost:8787" } },
});
