import type { Principal } from "../services/principal.ts";
/** Additional current caller authorization required for full configuration export. */
export type DeliveryAuthorization = {
  principal: Principal;
  subscription_id: string;
  revision: number;
};
