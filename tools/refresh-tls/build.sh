#!/usr/bin/env bash
# Rebuild only when updating the audited inputs. Normal PP builds use the checked-in module.
set -euo pipefail
cd "$(dirname "$0")/../.."
export CARGO_TARGET_DIR="${CARGO_TARGET_DIR:-$PWD/.tmp/refresh-tls-target}"
export CARGO_HOME="${CARGO_HOME:-$HOME/.cargo}"
llvm_bin="$(rustc --print target-libdir)/../bin"
export AR_wasm32_wasip1="${AR_wasm32_wasip1:-$llvm_bin/llvm-ar}"
export CARGO_ENCODED_RUSTFLAGS="--remap-path-prefix=$PWD=/workspace"$'\x1f'"--remap-path-prefix=$CARGO_HOME=/cargo"
cargo build --locked --manifest-path tools/refresh-tls/Cargo.toml --target wasm32-wasip1 --release
install -m 644 "$CARGO_TARGET_DIR/wasm32-wasip1/release/refresh_tls.wasm" apps/worker/src/egress/refresh_tls.wasm
shasum -a 256 apps/worker/src/egress/refresh_tls.wasm
