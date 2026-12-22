declare module "@jitl/quickjs-wasmfile-release-sync/wasm" {
  const compiled: WebAssembly.Module;
  export default compiled;
}
declare module "*.wasm" {
  const compiled: WebAssembly.Module;
  export default compiled;
}
