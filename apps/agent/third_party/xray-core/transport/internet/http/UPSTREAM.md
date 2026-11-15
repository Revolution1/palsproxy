# Legacy HTTP/2 transport provenance

Transport sources initially copied unmodified from official XTLS/Xray-core v1.8.24, downloaded through the Go module checksum verifier. Module checksum: h1:Y2NumdlnJ9C9gvh1Ivs2+73ui5XQgB70wZXYCiI9DyY=. Original MPL-2.0 license is retained as UPSTREAM-LICENSE. The enclosing kernel remains v1.260327.0. The internal TLS adapter now imports this package and the local JSON builder accepts h2/http with host/path. Product APIs expose the independently validated single-Host H2 settings. dialer.go now aliases the shared common/buf.DelayedReadCloser to fix a reproduced response-publication race; the source hashes below describe the original snapshot. Explicit no-security clients now use mature HTTP/2 AllowHTTP and direct pinned dialing to match the original H2C listener; TLS and Reality clients keep their existing security paths. Modified hashes and evidence are tracked in third_party/LOCAL-PATCHES.md.

- `config.go` SHA-256 `514d17b471500e23f93d37aa7a2c4dcc3644652a0f05f297750d7d485f73c7ba`
- `config.pb.go` SHA-256 `97f66654c967257d611322af7be9861d111bfd78d9c880e1c0e026cda2d10432`
- `config.proto` SHA-256 `ac4f14f6fdbfb4a45b5e73b492696b3dbd510c5618b89b766d45fe10883b4eeb`
- `dialer.go` SHA-256 `cecb5dd5e065f9f9e6581bb7adc536a039e973f09cb88cde22048f8ce3928643`
- `http.go` SHA-256 `1f9bfd5ec5d71bad27e9683a28e46614fcb7c04b8cb7c9295492cbff6d287717`
- `hub.go` SHA-256 `888e164adc4c94e474ebd7715b8650136563b00382a79947e85961e8b6242527`
