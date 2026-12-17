# Local protocol dependency patches

Updated 2026-11-08. The Agent go.mod replaces the modules listed below with the source directories beside this document. Build and source distribution must include those directories. Upstream license and copyright files remain included in each source directory.

## Provenance

- SagerNet sing-shadowsocks v0.2.7, GPL-3.0-or-later. Original module checksum is h1:zaopR1tbHEw5Nk6FAkM05wCslV6ahVegEZaKMv9ipx8=.
- XTLS Xray-core v1.260327.0, MPL-2.0. Original module checksum is h1:g4TzxMwyPrxslZh6uD+FiG3lXKTrnNO+b4ky2OhogHE=.

Original source was copied from the checksum-verified Go module cache. A recursive comparison found changes only in the files below. The original dependency versions preserve the project's verified protocol combinations while these fixes are reviewed separately from a broad dependency upgrade.

## Changes

- sing-shadowsocks serverConn.Close closes its actual socket directly. Its Reader and Writer have no Close method. Inspecting the lazily initialized writer in the former common.Close arguments raced with response initialization and performed no additional cleanup.
- Xray PacketConnWrapper serializes cached packet ownership. Close signals blocked reads, interrupts the owned reader, and releases cached packets once. Late asynchronous read results release their buffers after the read has ended.
- Xray VLESS inbound and outbound retain an unsafe.Pointer and use unsafe.Add for TLS field offsets. Both check the reflected field types before use. This preserves allocation provenance for checkptr and fails explicitly for an unsupported TLS layout.

## Modified file SHA-256

- `sing-shadowsocks/shadowaead_2022/service.go` — `ccce992771f49d8a1628bfc6b733a9eadfbd71d8f680bd43325ebfcda53a68d1`
- `xray-core/common/singbridge/packet.go` — `2cdd40db10333c60c259d8d7b1aa16a5eaf83cea304f8bc691234d92ff3cc06a`
- `xray-core/proxy/vless/inbound/inbound.go` — `9776d38db71b3496817b9dd219cb931a84be05e5b62ab2b073564eba3a96b750`
- `xray-core/proxy/vless/outbound/outbound.go` — `3b93533ae53c1ee8a324cdabe39c5791cfa8f6aa21be09d3824cdc5e7512e8f2`

## Verification

The original Shadowsocks 2022 TCP case reproduced a race independently. VLESS Vision separately reproduced a checkptr failure. After the fixes, targeted real TCP/UDP and Vision tests passed, followed by go test -race ./... for all Agent packages. Logs are /tmp/palsproxy-protocol-race-patched.log and /tmp/palsproxy-agent-race-full.log. No race or checkptr checks were disabled.

For an upstream upgrade, compare these fixes with the candidate source, preserve the supported protocols, and rerun the real protocol and Agent tests before removing a local replacement.

## AnyTLS closure error synchronization

Added 2026-11-07. anytls/sing-anytls v0.0.11 is included under its original GPL-3.0-or-later license. Original module checksum is h1:w8e9Uj1oP3m4zxkyZDewPk0EcQbvVxb7Nn+rapEx4fc=. Only session/stream.go differs from the checksum-verified module. A dedicated RWMutex protects the terminal error read by concurrent application Read/Write and session closure. Blocking IO and existing close hooks remain outside that lock.

- `sing-anytls/session/stream.go` — `69a73894dac906bbd7a9131c8f50ddb2bd4f571d4ba549723643a2e629caed4b`

The observed race is recorded in /tmp/palsproxy-probe-dynamic-final.log. Ten repeated AnyTLS/dynamic-probe lifecycle runs passed in /tmp/palsproxy-probe-dynamic-repeat.log, followed by Agent-wide go test -race ./... in /tmp/palsproxy-probe-registry-agent-final.log.

## HTTP Upgrade proxy authentication isolation

Added 2026-11-07. sagernet/sing v0.8.2 is included under its original GPL-3.0-or-later license. Original module checksum is h1:kX1IH9SWJv4S0T9M8O+HNahWgbOuY1VauxbF7NU5lOg=. Only protocol/http/handshake.go differs from the checksum-verified module. After validating proxy authentication, remove Proxy-Authorization before forwarding any request, including HTTP Upgrade. Ordinary forwarded HTTP already stripped this header downstream, while the Upgrade branch wrote the authenticated request directly.

- `sing/protocol/http/handshake.go` — `6b94054bb2e5f14568d91ef671ab9e17cd85c2bb1c815b199e28ef7b84791881`

A real local HTTP Upgrade regression observed the credential at the destination before the fix (/tmp/palsproxy-http-upgrade-before.log). The same case, two large-body keep-alive requests, HTTP/TLS lifecycle and dynamic probes passed afterwards (/tmp/palsproxy-http-upgrade-fixed.log). No authentication validation or network restrictions were disabled. Source distribution must include this replacement alongside the other retained dependencies.

## Naive protocol codec extraction

Added 2026-11-07. naive-codec retains the unmodified protocol/naive/inbound_conn.go from checksum-verified sing-box v1.14.4, with the full original GPL-3.0-or-later license. Source SHA-256 is f61dd34c47421d06dc04c407016cc9984714bb511cf4f7afe8fa30c8c164d3a2. A separate bridge.go exposes constructors and the padding-header generator. Provenance is in naive-codec/UPSTREAM.md. The local module reuses the existing sing version for these codec APIs.

## gRPC send and close synchronization

Added 2026-11-07. The retained Xray version allowed CloseSend to race with Send. Both single- and multi-hunk writers now serialize sends and CloseSend, close exactly once, and signal cancellation before waiting for the send lock so flow-controlled sends can exit. Writes after closure fail with ErrClosedPipe. Original licenses remain unchanged.

- `xray-core/transport/internet/grpc/encoding/hunkconn.go` — `26d6d912f404db57472da8f5f945d4bc918de00014aeae2087d6a171f368c83a`
- `xray-core/transport/internet/grpc/encoding/multiconn.go` — `84880393202944ea468d603cb5d75b231bc601e426b5eac011c91efd780cbe5a`

Regression coverage in internal/core/grpc_close_test.go checks blocked send cancellation, eight concurrent closes, no overlapping CloseSend, and post-close rejection for both encodings. Five repeated race-enabled real TCP/WS/gRPC member tests and transport validation passed in /tmp/palsproxy-grpc-close-fixed.log. This does not validate control-plane gRPC configuration or the full Agent suite.

## XHTTP response and upload ownership synchronization

Added 2026-11-07. Three races were reproduced by real VMess/VLESS/Trojan TLS clients across XHTTP stream-one, stream-up and packet-up. WaitReadCloser now synchronizes response publication and closure, rejects late bodies by closing them, and wakes readers on early closure. uploadQueue uses an atomic closed state, a cancellation signal that unblocks full-queue producers before acquiring the write lock, and synchronized stream-reader ownership. Close drains queued readers without assigning them to an active reader. uploadWriter captures buffer length before transferring ownership to the pipe; downstream HTTP readers may immediately consume/release it.

- `xray-core/transport/internet/splithttp/client.go` — `15b31c0bcdd90067c0d769bf83ebb67d9455a201304df7f08f6801225e3cb212`
- `xray-core/transport/internet/splithttp/upload_queue.go` — `7d498bdaa23739ff56214be46cda8315fdd510ca71f89d78b99d05f7c0dfebd4`
- `xray-core/transport/internet/splithttp/dialer.go` — `3994d4ab6e4869b2c48a5eda2b5b2392f84039e69d653c3e83811362dadec479`

Original failure: /tmp/palsproxy-xhttp-core.log. Real TLS member tests plus late-response/full-queue/stream-cancel regressions and transport validation passed three repeated race runs in /tmp/palsproxy-xhttp-fixed.log. Agent-wide race validation is tracked separately in /tmp/palsproxy-xhttp-agent-batch.log. Original MPL-2.0 source and notices remain included.

## Legacy H2 transport compatibility candidate

Added 2026-11-07. transport/internet/http contains six unmodified files from official Xray v1.8.24, checksum-verified through Go modules. Its original license, exact source hashes and inactive status are documented in that directory/UPSTREAM.md. It compiles against the retained v1.260327.0 kernel (/tmp/palsproxy-h2-compat-build.log), but is not imported by runtime adapters or enabled by JSON configuration. Next checks must cover real interoperability, TLS and member lifecycle before activation. This restoration is separate from XHTTP and does not close the legacy H2 requirement.

## Legacy H2 runtime adapter and shared delayed response body

Added 2026-11-07. Restore h2/http protocol lookup and a limited HTTPConfig builder with host/path only. TLS adapter registers the original H2 listener/dialer. Real H2 clients reproduced the old WaitReadCloser.Set/Read race (/tmp/palsproxy-h2-core.log). The fixed delayed-body implementation is now shared in common/buf/delayed_reader.go by legacy H2 and XHTTP aliases. Late bodies close once, Close wakes waiting reads and blocking reads remain outside the state lock. Three repeated race runs covering three-protocol H2, existing TLS transports and XHTTP closure regression passed (/tmp/palsproxy-h2-core-fixed.log). This does not yet validate H2 Fleet, public APIs or native subscription clients. The enclosing MPL-2.0 and retained original legacy license apply.

- `xray-core/common/buf/delayed_reader.go` — `4cd5a30f9402b98c74b53ede47a0f71253fa544690ca57fb566a8d066f053486`
- `xray-core/transport/internet/splithttp/client.go` — `a9f33c14366f51de3145a11b49fc65ef22d81fb4b0e25bc8bea5ba50d8d8c2e2`
- `xray-core/transport/internet/http/dialer.go` — `aab70263b293b3371552077b2295127d80ec60213a9169705ad4e1011038ee14`
- `xray-core/infra/conf/legacy_http.go` — `ccd28c8b9f72e9f22a3dffc7ba3bd2d61b6fa0304d0ddbfb7dad3d4c3479b0d9`
- `xray-core/infra/conf/transport_internet.go` — `c139bfac953b4e32ececbe1507225365048cea5805f14543b4d6c798c7ab67fd`

## Explicit H2C client transport

Added 2026-11-07. The restored legacy listener already accepts H2C. Its dialer now permits clear HTTP/2 only when both TLS and Reality are absent: reuse x/net/http2 AllowHTTP and the existing pinned destination dialer; otherwise preserve the TLS/Reality handshake and verification. URL scheme follows the explicit security setting. Actual VMess/VLESS H2C and original TLS/Fleet lifecycle race tests passed (/tmp/palsproxy-no-tls-agent.log); the complete Agent race passed (/tmp/palsproxy-no-tls-agent-full.log). Current dialer hash is recorded above.

## XHTTP accepted connections and concurrent client closure

Added 2026-11-07. XHTTP Listener.Close closed only the listening socket, leaving accepted HTTP/2 connections serving the replaced core. A real persistent H2C connection still returned 404 after core Close before the fix (test TestXHTTPCloseTerminatesAcceptedHTTP2; /tmp/palsproxy-xhttp-extra-close-before.log). Close now uses the standard http.Server.Close and also closes the socket if Serve startup lost the race. This preserves revocation and lets clients with XMUX reconnect to the current core. Advanced concurrent uploads additionally exposed unsynchronized DefaultDialerClient.closed writes; replace the flag with standard atomic.Bool. Five repeated race runs cover closure, upload queue handoff and three-protocol advanced TCP/UDP (/tmp/palsproxy-xhttp-extra-close-after.log). MPL-2.0 and retained upstream notices continue to apply.

- `xray-core/transport/internet/splithttp/hub.go` — `e27ab90044ca4e7ba48a11de711d2416537d074d80e98616ee4f710ada89d8fc`
- `xray-core/transport/internet/splithttp/client.go` — `b46240dcbaa57e9e9269c4e07f888196aff02271eddedbdfaef4c2441647d542`

## Unified diagnostic user updates and connection closure

Added 2026-11-07. sing-quic v0.6.5 is retained from the checksum-verified original module zip with its original GPL-3.0-or-later LICENSE. Its three service files add a short RWMutex around UpdateUsers snapshots and authentication lookups; TUIC reads UUID and password from the same snapshot. Existing wire protocols, client implementations and user sessions remain unchanged. AnyTLS v0.0.11 receives the same synchronization around its password hash snapshot. Independent short-lived identities use the public library APIs, not copied protocol handshakes. SS2022 diagnostics remain disabled and no server shared key is sent to the executor.

A real TUIC diagnostic cancellation exposed CachedConn buffer Read/Close races. Protect cached-buffer ownership with a short mutex, detach cached writes before blocking IO, and close the underlying socket outside the cache lock. Existing sing license and notices remain. Seven native library lifecycle combinations plus the existing registry passed race validation in /tmp/palsproxy-probe-library-lifecycle-fixed.log.

Concentrated protocol checks also reproduced legacy H2 response writes after ServeHTTP had returned. Serialize flushWriter writes and wait for the active write after the connection closes, before allowing net/http to reclaim the response writer. Late writes observe done and return without touching it. MPL-2.0 and original restored transport notices apply. Verification is tracked in the unified probe batch, not claimed complete solely by this patch record.

- `sing-anytls/service.go` — `26c1cb821d234f7cb9ea3986dc7266b2604f5d4f3b10dd5666082cfe41512b31`
- `sing-quic/hysteria/service.go` — `63525324564c437c503e6cadac8ca629f995b81d2b700738a44885ee72f18c2a`
- `sing-quic/hysteria2/service.go` — `0158805d081aabc3da71d9e34220069bfd4726de0605b3e92c3997fd91d63613`
- `sing-quic/tuic/service.go` — `7e04987db0c96d03b9a18fc5899ba3205927fa164513ceeae33089d5d5840d95`
- `sing/common/bufio/cache.go` — `dddd2ef0b51d2d7de056d75dd3ed030e04be97eef5bc6742ce73a36f0b8fbb9a`
- `xray-core/transport/internet/http/hub.go` — `1bfbcc96953e28e3aed4ac9457fbc9ce7169b34121a7b5402b1b1365294f7dd1`

## sing-mux H2 lifecycle backports

Added 2026-11-08. Retain checksum-verified sing-mux v0.3.4 (h1:ZQplKl8MNXutjzbMVtWvWG31fohhgOfCuUZR4dVQ8+s=) and original GPL-3.0-or-later LICENSE, using the existing sing v0.8.2 rather than upgrading its shared protocol dependencies. Only h2mux.go and h2mux_conn.go differ from the original module cache. Backport the corresponding fixes from checksum-verified v0.3.10-0.20260929204512-caf09fe32475: channel-synchronized late reader publication/close, sync.Once server-session shutdown, shutdown-aware inbound handoff, and initialized CONNECT headers. A real member revocation reproduced close-of-closed-channel before the backport (/tmp/palsproxy-multiplex-wire.log). Five repeated race runs now cover three protocols, three mux formats, both padding modes, decoded TCP/UDP accounting, member revoke/reconnect and ordinary connections (/tmp/palsproxy-multiplex-wire-fixed.log). The surrounding adapter keeps vector writes on the decoded Xray/TLS stream; syscall access is for Brutal socket configuration only. Linux tcp-brutal behavior is not proven by these macOS tests. This is internal Agent progress, not public UI/API acceptance.

- `sing-mux/h2mux.go` — `3c7fe294af2b772a1cc1051aa3ae13362a4e5b64a87bd3e415e13b5602271585`
- `sing-mux/h2mux_conn.go` — `983a3ef7cd17d98195a5cd3cfa106be44697ebbc9b8cdcc8197b17af2eb8bfaf`

## SS2022 client cancellation and encrypted UDP receive size

Added 2026-11-08. The retained sing-shadowsocks v0.2.7 clientConn.Close read lazily initialized reader/writer pointers during cancellation (race reproduced in /tmp/palsproxy-chacha-ports-core.log). Neither Reader nor Writer implements Close, so those reads add no cleanup. Close the actual transport directly, matching the earlier serverConn fix. Preserve the original GPL notice and protocol implementation.

A standard 8192-byte plaintext ChaCha UDP packet, plus its encryption headers, exceeded Xray's default 8192-byte inbound receive buffer and was truncated before authentication (/tmp/palsproxy-chacha-ports-core-fixed2.log). Add an optional UDPReceiveBufferSize interface for the two SS2022 inbound types and a bounded HubPacketSize option. SS2022 receives up to 65535 raw bytes with bytespool-backed buffers; the UDP queue length decreases from 256 to 32 so maximum queued payload bytes do not exceed the old budget. Other inbounds retain their original buffer size, allocation path and queue capacity. No cipher, authentication or replay construction changes.

ChaCha per-member standard inbounds, direct library TCP, Xray client UDP, precise member counters, one-second active revocation, cross-port wrong keys, invalid configurations, TCP/UDP bind failure rollback and the five existing Shadowsocks cipher paths passed three race repetitions (/tmp/palsproxy-chacha-ports-core-batch.log, 65.265s). Private offsets and Fleet teardown/retained endpoints passed three further repetitions (/tmp/palsproxy-chacha-ports-agent-batch.log). An early fixture used Xray's memory net.Conn for passive EOF and hung until its client timeout; direct socket verification proves closure without changing TCP worker behavior. No TCP shutdown patch is retained. Public Worker/API/UI completion and native-client acceptance remain separate work.

- `sing-shadowsocks/shadowaead_2022/protocol.go` — `e10770bef40895c039cf1686fd9fa4041a07403e92d203a7a4fc27cdb080c4c0`
- `xray-core/transport/internet/udp/hub.go` — `e102901ad1fdffcc6e75efdab870916b5bb46393f3432cea9e969b6bbe96c003`
- `xray-core/app/proxyman/inbound/worker.go` — `d4ca16840fe59decbac23d107a887b32298d4e5b80de0dcf1d45457c0ac313a9`
- `xray-core/proxy/shadowsocks_2022/inbound.go` — `c52af48da601075eb9f1811c580a0067a0f688e80bbbf6b68b5f3a4513614ca3`
- `xray-core/proxy/shadowsocks_2022/inbound_multi.go` — `0a4dfd5695b90d02d70b37ce0e2ec5b57fd28966364ba84af39f6ad5641a538b`

## gRPC listener startup and immediate shutdown

Added 2026-11-08 after the full Agent regression observed a VLESS/gRPC listener connection failure. The retained Xray grpc/hub.go bound its socket inside the serving goroutine and returned success before binding; an occupied port therefore also returned false success. A deterministic occupied-port regression reproduced that failure. Bind and optional listener wrapping now complete synchronously and propagate errors. The Listener owns its socket and explicitly closes it after stopping gRPC, covering shutdown before Serve starts. Protocol encodings, TLS/Reality and credentials are unchanged. Regression tests in internal/core/transport_listener_test.go cover occupied-port rejection and 30 immediate-close/rebind cycles. Original notices remain unchanged.

- `xray-core/transport/internet/grpc/hub.go` — `9c8bcacd52653f7380b526835e761c86a5d80b2233cded0264bcf16e113fac34`

Ten race repetitions of binding/closing and both gRPC writer close tests passed. The accompanying probe matrix had a separate VLESS/WS egress failure; do not claim the full probe run passed or that the socket fix explains this different failure. Logs /tmp/palsproxy-grpc-bind-before.log and /tmp/palsproxy-grpc-bind-fixed.log.

Final affected-package race verification passed: internal/core 151.214s and internal/probe 2.389s (/tmp/palsproxy-chacha-agent-affected-final.log). This does not establish the cause of the separate intermittent VLESS/WS egress failure.


## HTTP/2 listener startup and immediate shutdown

Added 2026-11-08 after a bounded 200-round native probe matrix reproduced a VLESS/H2 listener failure (not the separate VLESS/WS egress failure). HTTP/2 bound inside its serving goroutine, just as the previously fixed gRPC listener did. A deterministic occupied-port test proves it reported success before binding (/tmp/palsproxy-h2-bind-before.log). Bind the standard TCP/Unix socket synchronously, return the bind error, and retain the socket for immediate Close even before Serve/ServeTLS starts. TLS/Reality and HTTP/2 wire handling remain unchanged; no startup retries, sleeps or widened deadlines.

The shared transport_listener_test.go now covers gRPC and H2C occupied ports and 30 immediate-close/rebind cycles each. Twenty race repetitions pass (/tmp/palsproxy-h2-bind-fixed.log). The unchanged real protocol probe matrix passes 50 race repetitions after the fix (/tmp/palsproxy-probe-matrix-h2-fixed.log, 24.986s). Test-only synchronized traces record dial/read/write/TLS errors without payloads or credentials. This does not establish the cause of the earlier WebSocket egress failure.

- `xray-core/transport/internet/http/hub.go` — `6c3183df0b4565fdd2f805576a361354d48a5669b1d603bb15aef7d6ec92162a`

## Per-instance connection diagnostics (2026-12-17)

Xray's standard text logs stay disabled. A context-local callback observes TCP admission, handshake failures before user identification, Reality rejection and the result of direct TCP dialing after retries. The Agent maps errors to fixed categories without formatting them. No global logger, session data or address is passed to the store. Verify with TestTrojanRealTLSMembers and the managed control outage test.

- `xray-core/common/session/context.go` — `4dd581ab51d376fd229295a1250c0c95c2d1882575babfcdc5ed21ca15d0bebd`
- `xray-core/app/proxyman/inbound/worker.go` — `935f80fb9bec69934a0756ba90d0ab986d49bfcf690c656abd8b0beffd6eb716`
- `xray-core/transport/internet/tcp/hub.go` — `617fb8dbb2923d036077685ed58a6146df2bb85d868048682695ff06f2048634`
- `xray-core/proxy/freedom/freedom.go` — `8d525b4beabee1808779624976e6f1e2ccec1658f7d4a70ac2accb77dae2cfbb`
