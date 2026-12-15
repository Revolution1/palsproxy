import { parsePastedSubscription, SubscriptionParseError } from "@palsproxy/subscriptions/import";

// Parse full rulesets off the UI thread. Only the normalized nodes and their hints leave this worker.
self.onmessage = ({ data }: MessageEvent<string>) => {
  try {
    const { nodes, upstreamGroups, upstreamRoutes } = parsePastedSubscription(data);
    self.postMessage({
      nodes,
      upstream_groups: upstreamGroups && Array.from(upstreamGroups),
      upstream_routes: upstreamRoutes && Array.from(upstreamRoutes),
    });
  } catch (error) {
    self.postMessage({
      error: error instanceof SubscriptionParseError ? error.code : "source_invalid_content",
    });
  }
};
