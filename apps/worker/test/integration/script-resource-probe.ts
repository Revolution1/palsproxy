import { createTestWorker } from "../fixtures/miniflare.ts";
/** Diagnostic, not part of normal tests: an external watchdog kills this probe's process group. */
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

if (process.argv.includes("--child")) {
  const bundle = await build({
    stdin: {
      contents: `import {runRecipeScript} from './apps/worker/src/adapters/recipe-script.ts';
 export default {async fetch(request,env){try{await runRecipeScript(env.LOADER,'export default ()=>{while(true){}}',[]);return new Response('unexpected success');}catch(error){return new Response(error.code);}}};`,
      resolveDir: fileURLToPath(new URL("../../../../", import.meta.url)),
      loader: "ts",
    },
    bundle: true,
    format: "esm",
    platform: "browser",
    write: false,
  });
  const runtime = createTestWorker({
    modules: true,
    script: bundle.outputFiles[0].text,
    compatibilityDate: "2026-08-06",
    workerLoaders: { LOADER: {} },
  });
  try {
    await runtime.ready;
    console.log("PROBE_READY");
    const response = await runtime.dispatchFetch("https://probe.invalid/");
    console.log("PROBE_RESULT " + (await response.text()));
  } finally {
    await runtime.dispose();
  }
} else {
  if (process.platform === "win32")
    throw Error("This diagnostic requires POSIX process groups");
  const child = spawn(
    process.execPath,
    [fileURLToPath(import.meta.url), "--child"],
    {
      cwd: fileURLToPath(new URL("../../../../", import.meta.url)),
      detached: true,
      stdio: ["ignore", "pipe", "pipe"],
    },
  );
  let watchdog = false,
    ready = false,
    output = "",
    errors = "";
  const kill = () => {
    try {
      process.kill(-child.pid!, "SIGKILL");
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ESRCH") throw error;
    }
  };
  let timer = setTimeout(() => {
    watchdog = true;
    kill();
  }, 10000);
  const onSignal = () => {
    kill();
    process.exitCode = 1;
  };
  process.once("SIGINT", onSignal);
  process.once("SIGTERM", onSignal);
  child.stdout.on("data", (chunk) => {
    output = (output + chunk.toString()).slice(-8192);
    if (!ready && output.includes("PROBE_READY")) {
      ready = true;
      clearTimeout(timer);
      timer = setTimeout(() => {
        watchdog = true;
        kill();
      }, 4000);
    }
  });
  child.stderr.on("data", (chunk) => {
    errors = (errors + chunk.toString()).slice(-8192);
  });
  try {
    const code = await new Promise<number | null>((resolve, reject) => {
      child.once("error", reject);
      child.once("exit", resolve);
    });
    if (watchdog) {
      console.log(
        ready
          ? "FAIL: local Worker CPU loop required external process-group termination."
          : "FAIL: local Worker did not become ready.",
      );
      process.exitCode = 1;
    } else if (code !== 0) {
      console.error(errors);
      process.exitCode = 1;
    } else {
      process.exitCode = 2;
      console.log(output.trim());
      console.log(
        "INCONCLUSIVE: process exited; inspect result before claiming CPU enforcement.",
      );
    }
  } finally {
    clearTimeout(timer);
    kill();
    process.removeListener("SIGINT", onSignal);
    process.removeListener("SIGTERM", onSignal);
  }
}
