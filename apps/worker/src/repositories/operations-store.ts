import type { Bindings } from "../types.ts";
import { OperationsRepository } from "./operations.ts";
import { PgOperations } from "./postgres/operations.ts";
export type OperationsStore = Pick<
  OperationsRepository,
  "act" | "readControlReceipt"
> & {
  list(
    ...args: Parameters<OperationsRepository["list"]>
  ): Promise<
    Omit<Awaited<ReturnType<OperationsRepository["list"]>>, "agents"> & {
      agents: number | null;
    }
  >;
};
export function operationsStore(env: Bindings): OperationsStore {
  return env.DATABASE_PROVIDER === "postgres"
    ? new PgOperations(env)
    : new OperationsRepository(env.DB);
}
