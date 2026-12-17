import { inspectPastedSubscription, SubscriptionParseError } from "@palsproxy/subscriptions/import";

// Parse full rulesets off the UI thread. Return normalized nodes, hints and diagnostics without raw values.
self.onmessage = ({ data }: MessageEvent<string>) => {
  try {
    const { nodes, issues, upstreamPolicies, upstreamGroups, upstreamRoutes } = inspectPastedSubscription(data);
    self.postMessage({
      nodes,
      issues,
      upstream_policies: upstreamPolicies,
      upstream_groups: upstreamGroups && Array.from(upstreamGroups),
      upstream_routes: upstreamRoutes && Array.from(upstreamRoutes),
    });
  } catch (error) {
    self.postMessage({
      error: error instanceof SubscriptionParseError ? error.code : "source_invalid_content",
    });
  }
};
