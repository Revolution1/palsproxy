import type { SubscriptionTarget } from "@palsproxy/contracts";
import { SubscriptionLinkControls } from "./link-controls";

export function CopySubscriptionLink(props: {
  id: string;
  initialTarget?: SubscriptionTarget;
  revision?: number;
  disabled?: boolean;
}) {
  return <SubscriptionLinkControls {...props} />;
}
