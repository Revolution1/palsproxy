# Naive codec provenance

Upstream is SagerNet/sing-box v1.14.4, protocol/naive/inbound_conn.go. The source file is byte-identical to the verified Go module.

- Module checksum h1:KV6J8v1zMUu7BZA93nD9HGMmQnNC46VTuYaKEHkP+gA=
- Source SHA-256 f61dd34c47421d06dc04c407016cc9984714bb511cf4f7afe8fa30c8c164d3a2
- Source URL https://github.com/SagerNet/sing-box/blob/v1.14.4/protocol/naive/inbound_conn.go
- Original GPL-3.0-or-later license and copyright are retained in LICENSE.

bridge.go exposes constructors and the header generator used by the Agent adapter. The HTTP/3 error hook remains unset. The local module binds the existing verified sing v0.8.2 APIs. Naive server lifecycle, TLS, authentication and accounting belong to the Agent; the protocol framing remains upstream code.
