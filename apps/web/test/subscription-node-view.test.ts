import test from "node:test";
import assert from "node:assert/strict";
import {
  preservesSubscriptionDraft,
  readNodeView,
} from "../src/lib/subscription-node-view.ts";

test("inventory URL values are bounded and invalid values fall back to safe view defaults", () => {
  const source = crypto.randomUUID();
  assert.deepEqual(
    readNodeView(
      new URLSearchParams(
        `node_q=Tokyo&node_source=${source}&node_protocol=ss&node_region=JP&node_inclusion=excluded&node_page=2`,
      ),
    ),
    {
      search: "Tokyo",
      sourceId: source,
      protocol: "ss",
      region: "JP",
      inclusion: "excluded",
      page: 1,
    },
  );
  assert.equal(
    readNodeView(new URLSearchParams("node_protocol=vless")).protocol,
    "vless",
  );
  assert.deepEqual(
    readNodeView(
      new URLSearchParams(
        "node_source=bad&node_protocol=bad&node_region=bad&node_inclusion=bad&node_page=-1",
      ),
    ),
    {
      search: "",
      sourceId: "all",
      protocol: "all",
      region: "all",
      inclusion: "all",
      page: 0,
    },
  );
  assert.equal(
    readNodeView(
      new URLSearchParams({ node_q: "x".repeat(100), node_page: "999" }),
    ).search.length,
    80,
  );
  assert.equal(
    readNodeView(new URLSearchParams({ node_page: "999" })).page,
    499,
  );
});

test("only inventory query changes on the same subscription preserve mounted drafts", () => {
  const pathname = "/subscriptions/" + crypto.randomUUID();
  const current = { pathname, search: "?tab=inputs&edit=1" };
  assert(
    preservesSubscriptionDraft(current, {
      pathname,
      search: "?edit=1&tab=inputs&node_q=Tokyo&node_page=2",
    }),
  );
  for (const search of [
    "?tab=overview&edit=1",
    "?tab=inputs",
    "?tab=inputs&edit=1&addSource=" + crypto.randomUUID(),
    "?tab=inputs&edit=1&other=1",
  ])
    assert.equal(
      preservesSubscriptionDraft(current, { pathname, search }),
      false,
    );
  assert.equal(
    preservesSubscriptionDraft(current, {
      pathname: "/subscriptions/" + crypto.randomUUID(),
      search: current.search,
    }),
    false,
  );
  assert.equal(
    preservesSubscriptionDraft(
      { pathname: "/subscriptions/new", search: "" },
      { pathname: "/subscriptions/new", search: "?node_q=x" },
    ),
    false,
  );
});

test("dismissing a plan keeps the draft but source selection and navigation still need confirmation", () => {
  for (const pathname of [
    "/subscriptions/new",
    "/subscriptions/" + crypto.randomUUID(),
  ]) {
    const current = { pathname, search: "?fit=backup&source=a" };
    assert(
      preservesSubscriptionDraft(current, { pathname, search: "?source=a" }),
    );
    assert(
      !preservesSubscriptionDraft(current, { pathname, search: "?source=b" }),
    );
    assert(
      !preservesSubscriptionDraft(current, {
        pathname: "/recipes",
        search: "?source=a",
      }),
    );
  }
});
