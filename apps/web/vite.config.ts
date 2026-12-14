import { defineConfig } from "vite";
import tailwindcss from "@tailwindcss/vite";
export default defineConfig({
  resolve: { alias: { "@": new URL("./src", import.meta.url).pathname } },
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
  plugins: [tailwindcss()],
  server: { host: "127.0.0.1", proxy: { "/api": "http://localhost:8787" } },
});
