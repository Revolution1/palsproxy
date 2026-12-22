# Source refresh TLS module

The Worker bundles `apps/worker/src/egress/refresh_tls.wasm` directly. Regular site builds do not require Rust. The release SHA-256 for this revision is `1cccf35ce96c441489c2b0dc45bbab53c6add8a026217ec3cbd29acc07c9805b`.

Rebuild from the repository root with Rust 1.98.1, the wasm32-wasip1 target, llvm-tools-preview (llvm-ar) and clang with WebAssembly support.

```sh
rustup target add wasm32-wasip1
rustup component add llvm-tools-preview
bash tools/refresh-tls/build.sh
```

The Rust adapter uses rustls 0.23.49 with ring 0.17.14, webpki-roots 1.0.12 and httparse 1.10.1. The JS host supplies the clock and random bytes, with no file or network imports. The TLS client checks public roots and the upstream hostname. This build supports TLS 1.2 and 1.3. The ring provider is deprecated by rustls and lacks post-quantum support. It was selected for the single wasm32-wasip1 module. Re-evaluate the provider when a supported replacement builds on this target and passes the Worker lifecycle and size checks.

When updating, check stable crate releases, trust roots and advisories, update Cargo.lock, [notices](NOTICE.txt), binary and checksum together, and retest in workerd. Never add local test roots to the distributed module.
