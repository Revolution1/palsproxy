/// <reference types="vite/client" />
declare const __PP_BUILD__: ReturnType<typeof import("../../../tools/release.mts").buildInfo> & { built_at: string; agent_commit?: string };
