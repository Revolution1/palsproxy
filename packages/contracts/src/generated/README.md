# Generated Mieru traffic-pattern descriptor

`mieru-pattern.ts` contains only TrafficPattern, TCPFragment, NoncePattern, PaddingPattern, LowEntropyPattern and their referenced enums from the checksum-pinned Mieru v3.39.0 `appctl/proto/base.proto` schema. Its original GPL-3.0-or-later license is preserved as mieru-pattern-LICENSE. Descriptor generation does not introduce a second wire-format implementation.

Regenerate from the repository root:

```sh
(cd apps/agent && go run ./tools/export-mieru-pattern) > packages/contracts/src/generated/mieru-pattern.ts
(cd apps/agent && go run ./tools/export-mieru-pattern --vectors) > packages/subscriptions/test/fixtures/mieru-pattern-vectors.json
```

The exporter uses the Agent's pinned Go module. The vector exporter calls upstream trafficpattern.Validate; these synthetic test values contain no user data. Shared TypeScript checks use @bufbuild/protobuf v2.11.0 and this descriptor without eval or runtime code generation. Semantic bounds mirror upstream Validate; binary input must be canonical and contain no unknown fields. Keep changes to upstream validation, the descriptor, both languages and parity vectors together.
