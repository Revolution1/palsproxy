import test from "node:test";
import assert from "node:assert/strict";
import {subscriptionTab,subscriptionTabs} from "../src/features/subscription-library/navigation.ts";

test("subscription tabs preserve current tasks and map legacy code and trials",()=>{
  for(const tab of subscriptionTabs) assert.equal(subscriptionTab(tab),tab);
  assert.equal(subscriptionTab("code"),"advanced");
  assert.equal(subscriptionTab("test"),"advanced");
  assert.equal(subscriptionTab("nodes"),"inputs");
  assert.equal(subscriptionTab("endpoints"),"overview");
  assert.equal(subscriptionTab(null),"overview");
  assert.equal(subscriptionTab("missing"),"overview");
});
