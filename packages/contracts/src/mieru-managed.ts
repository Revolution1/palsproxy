import {validManagedPortRanges} from "./managed-ports.ts";
export {MANAGED_MAX_LISTEN_PORTS as MIERU_MAX_LISTEN_PORTS,managedPortRangeFields as mieruManagedPortFields} from "./managed-ports.ts";
/** Preserve the existing Mieru-only helper for SDK consumers. */
export function validManagedMieruPorts(value:Parameters<typeof validManagedPortRanges>[0]):boolean{return value.protocol!=="mieru"||validManagedPortRanges(value);}
