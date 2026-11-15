# 本地脚本执行边界评估

当前 Worker Loader 的同步死循环无法被本地 CPU 配置抢占，原始诊断见 subscription-engine.md。新候选为 QuickJS WebAssembly 独立解释器，当前仅作开发诊断，不作为上线能力。

## 选型依据

- [官方运行时 API](https://github.com/justjake/quickjs-emscripten/blob/main/doc/quickjs-emscripten-core/classes/QuickJSRuntime.md) 提供 interrupt handler、堆和栈限制。
- [上游问题 #275](https://github.com/justjake/quickjs-emscripten/issues/275) 报告 Emscripten 内存统计低估、递归及部分宿主 API 的边界问题。不能把 setMemoryLimit 当成硬上限。
- [上游提案 #283](https://github.com/justjake/quickjs-emscripten/pull/283) 说明可用现有 wasmMemory 注入带 maximum 的 WebAssembly.Memory；不引入该未合并提案代码。

探针每个场景在独立 Node 子进程运行，外部 10 秒看门狗，固定测试代码、不接收用户上传。每次创建单独 WASM memory，初始 16 MiB、最大 32 MiB，QuickJS 堆配置 8 MiB，栈 128 KiB，中断回调最多 1000 次，Promise 作业最多 1000 次。中断计数是计算步骤预算，不是毫秒 CPU 时间；不能依赖 Workers 请求内不推进的时钟作为唯一终止条件。

观察正常执行、无宿主 process/fetch、同步死循环、内存分配、递归、Promise 作业链以及失败后新 runtime 是否可恢复。后续还需真实 workerd 兼容、原生长操作、模块导入/异步语义、输出边界、并发和资源回收验证，才能连接上传/预览/订阅链路。

## 本轮实测结果

依赖固定为 quickjs-emscripten-core / @jitl/quickjs-wasmfile-release-sync 0.32.0（开发依赖），供应链安装检查通过。命令：`node apps/worker/test/integration/quickjs-resource-probe.ts`。父进程逐个启动独立 POSIX 进程组，结束/超时都清理整个组；不依赖同步脚本内的定时器。

Node 五项探针均通过：正常输出 42 且 fetch/process 不存在；同步循环在第 1001 次中断回调失败；内存分配失败时 WASM 为 32,047,104 字节，低于 33,554,432 字节硬上限；递归失败；无限 Promise 链达到作业预算后停止。每次清理后新上下文仍能计算 42。

真实 Miniflare/workerd 中使用 workerd 条件导出的模块加载器、静态 CompiledWasm 导入和独立内存实例，正常表达式成功；死循环和内存分配均被拒绝，观测内存与 Node 相同；外部看门狗未触发。没有打开公网服务或修改人工预览绑定。

这些结果证明候选方案能在本地 Workers 阻断已测循环/内存场景，优于当前 Worker Loader 本地探针；仍未证明所有原生长操作、完整 ES module/async build 契约、结果序列化边界、并发容量、异常恢复及无宿主能力的全面隔离。下一步将按这些边界实现内部适配器并测试，再决定是否开放业务入口，不将本轮诊断当作脚本功能完成。

## 完整编排内部适配器与新缺口

新增内部 recipe-quickjs.ts，仍未连接任何公开 API。每次新 WASM 实例、固定内存和执行预算；只向 guest 注入 recipeContext 的安全节点 JSON，模块加载器只允许本次 user 模块，不提供 fetch/process/console 等宿主桥接。runner 在导入用户模块前捕获 JSON 序列化函数，异步 build 结果通过 Promise 作业预算驱动，未决 Promise 返回 script_unsettled。输出限制字符及 UTF-8 字节，最后经 prepareRecipe 验证授权节点引用与规则；不使用宿主 eval/new Function。

扩展独立探针：正则回溯、toJSON 死循环、排序回调死循环均在第 1001 次中断时拒绝。内部编排探针覆盖正常 async build、重复执行全局状态隔离、模块顶层/函数死循环、未决 Promise、外部模块拒绝、序列化回调、过大输出、异常稳定码、越权节点引用及捕获序列化函数后抗覆盖；每个失败后重新执行合法编排成功。

**未通过的开放闸门**：在 async 模块中内存耗尽后，QuickJS runtime.dispose 触发 list_empty(gc_obj_list) 断言。基础同步内存探针此前没有暴露此问题。适配器尝试清理 context/runtime 并映射为 script_runtime_failed，整个 WASM 实例不复用；测试明确预期该错误，不将其称为正常清理通过。仍需证明该路径资源回收，并处理底层固定诊断日志；不能仅以新实例可以继续运行替代回收证明。当前 CLI 探针总体通过表示符合已记录预期，包含此已知失败，不意味着生产可开放。暂不引入全局 console 替换等影响其他请求的补丁。

## 上下文所有权修复（后续验证）

此前的 GC 断言已定位到包装器的上下文所有权，而非证明 QuickJS 本体无法清理。只读检查安装版本 quickjs-emscripten-core 0.32.0 的 executePendingJobs：当返回的 ctxPtr 未在 contextMap 中时会调用公开 newContext 创建包装上下文；runtime.dispose 仅释放其 scope，并不自动释放这些上下文。实测内存失败的第 3 个作业返回成功分支，但上下文数量从 1 变 2，因此只释放 batch.error.context 不足以修复。降低堆阈值至 2 MiB 同样失败，已恢复原 8 MiB 设置。

适配器通过实例级公开 newContext 方法收集本次运行创建的上下文，结束时逐个释放仍存活的对象，再释放 runtime；不读取或修改私有 contextMap，不改全局对象或第三方包。所有句柄仍按原有 finally 释放。未知清理异常继续映射 script_runtime_failed，不静默忽略。

Node 编排内存耗尽现在返回普通 script_failed，runtime.dispose 不再触发断言。真实 workerd 中连续 5 轮“异步编排内存耗尽→合法 async build”均通过，失败均为 script_failed，随后合法编排返回预期节点。原生资源探针仍通过，独立进程组看门狗未触发。探针保留 production_ready=false，但 cleanup_failure_reproduced 已改为 false。之前的“已知清理失败”记录是历史现象，不再作为当前阻塞；仍需并发容量、完整业务接入及更多边界测试。试装的 QuickJS-NG 对照依赖已删除，无需切换底层引擎。

## 并发保护与本地接口接入

内部执行器采用每实例 1 个执行名额。名额在异步初始化前占用，所有结果路径通过 finally 释放。真实 workerd 的 8 个同时调用返回 1 次成功和 7 次 script_busy，死循环与另一个同时调用分别返回 script_budget_exceeded 和 script_busy，随后合法执行成功。

本地公开 previewRecipeVersion 与网页已接入脚本，生产开关保持默认关闭。本地入口显式开启 SCRIPT_EXECUTION_ENABLED，SDK 能力按实际执行器注入状态返回。探针的 production_ready=false 表示云部署验收仍待进行。执行器改为运行依赖，WASM 通过 CompiledWasm 规则静态打包，dry-run gzip 为约 523 KiB。没有执行云部署。
