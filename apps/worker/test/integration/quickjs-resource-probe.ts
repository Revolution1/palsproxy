/** Diagnostic only. No uploaded code, production route or shared runtime. */
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";
import {
  newQuickJSWASMModuleFromVariant,
  newVariant,
} from "quickjs-emscripten-core";
import variant from "@jitl/quickjs-wasmfile-release-sync";

const cases: Record<string, string> = {
  normal:
    "JSON.stringify({answer:42,network:typeof fetch,host:typeof process})",
  loop: "while(true){}",
  regexp: "/(a+)+$/.test('a'.repeat(36)+'!')",
  stringify: "JSON.stringify({toJSON(){while(true){}}})",
  sort: "[2,1].sort(()=>{while(true){}})",
  memory:
    "const values=[];for(let i=0;i<200;i++)values.push(String(i)+'x'.repeat(1024*1024));values.length",
  recursion: "function f(){return f()+1}f()",
  promise:
    "Promise.resolve().then(function again(){return Promise.resolve().then(again)})",
};
const selected = process.argv[2];
if (selected === "recipe") {
  const { probeRecipe } = await import("./quickjs-recipe-probe.ts");
  await probeRecipe();
} else if (selected === "worker") {
  const { probeWorker } = await import("./quickjs-worker-probe.ts");
  await probeWorker();
} else if (selected) {
  if (!(selected in cases)) throw Error("unknown probe");
  const memory = new WebAssembly.Memory({ initial: 256, maximum: 512 });
  const module = await newQuickJSWASMModuleFromVariant(
    newVariant(variant, { wasmMemory: memory }),
  );
  const runtime = module.newRuntime();
  runtime.setMemoryLimit(8 * 1024 * 1024);
  runtime.setMaxStackSize(128 * 1024);
  let interrupts = 0;
  runtime.setInterruptHandler(() => ++interrupts > 1000);
  const context = runtime.newContext();
  let failed = false;
  try {
    const result = context.evalCode(cases[selected]);
    if (result.error) {
      failed = true;
      result.error.dispose();
    } else {
      if (selected === "normal")
        assert.equal(
          context.getString(result.value),
          '{"answer":42,"network":"undefined","host":"undefined"}',
        );
      result.value.dispose();
    }
    let jobs = 0;
    while (runtime.hasPendingJob() && jobs++ < 1000) {
      const batch = runtime.executePendingJobs(1);
      if (batch.error) {
        failed = true;
        batch.error.dispose();
        break;
      }
    }
    if (runtime.hasPendingJob()) failed = true;
    assert.equal(failed, selected !== "normal");
    assert(memory.buffer.byteLength <= 32 * 1024 * 1024);
  } finally {
    context.dispose();
    runtime.dispose();
  }
  // A fresh runtime must remain usable after each failure. Do not retain guest state.
  const recovery = module.newContext();
  try {
    const result = recovery.evalCode("21*2");
    assert(!result.error);
    assert.equal(recovery.getNumber(result.value), 42);
    result.value.dispose();
  } finally {
    recovery.dispose();
  }
  console.log(
    JSON.stringify({
      probe: selected,
      passed: true,
      interrupts,
      wasm_bytes: memory.buffer.byteLength,
    }),
  );
} else {
  if (process.platform === "win32")
    throw Error("POSIX process groups required");
  for (const name of [...Object.keys(cases), "worker", "recipe"]) {
    const child = spawn(
      process.execPath,
      [fileURLToPath(import.meta.url), name],
      { detached: true, stdio: ["ignore", "pipe", "pipe"] },
    );
    let stdout = "",
      stderr = "",
      watchdog = false;
    const kill = () => {
      try {
        process.kill(-child.pid!, "SIGKILL");
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "ESRCH") throw error;
      }
    };
    const timer = setTimeout(() => {
      watchdog = true;
      kill();
    }, 10000);
    child.stdout.on("data", (chunk) => {
      stdout = (stdout + chunk).slice(-65536);
    });
    child.stderr.on("data", (chunk) => {
      stderr = (stderr + chunk).slice(-65536);
    });
    const onSignal = () => kill();
    process.once("SIGINT", onSignal);
    process.once("SIGTERM", onSignal);
    try {
      const status = await new Promise<number | null>((resolve, reject) => {
        child.once("error", reject);
        child.once("close", resolve);
      });
      if (status !== 0 || watchdog) {
        console.error(JSON.stringify({ probe: name, passed: false, watchdog }));
        console.error(stdout.slice(-2000));
        console.error(stderr.slice(-2000));
        process.exitCode = 1;
      } else process.stdout.write(stdout);
    } finally {
      clearTimeout(timer);
      kill();
      process.removeListener("SIGINT", onSignal);
      process.removeListener("SIGTERM", onSignal);
    }
  }
}
