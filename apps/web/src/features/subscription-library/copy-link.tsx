import { SubscriptionLinkControls } from "./link-controls";

export function CopySubscriptionLink(props: {
  id: string;
  revision?: number;
  disabled?: boolean;
}) {
  return <SubscriptionLinkControls {...props} />;
}
