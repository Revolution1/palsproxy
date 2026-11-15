import test from "node:test";
import { invitationContract } from "./fixtures/invitation-contract.ts";
test("D1 invitation lifecycle uses shared service", (t) =>
  invitationContract(t, "d1"));
