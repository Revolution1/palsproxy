import test from 'node:test';
import assert from 'node:assert/strict';
import {presenceSummary} from '../src/domain/presence-summary.ts';
import type {AgentPresence} from '@palsproxy/contracts';
test('presence history counts distinct observed members, retains zero nodes and never includes identities or IP totals',()=>{
 const a=crypto.randomUUID(),b=crypto.randomUUID(),nodes=[crypto.randomUUID(),crypto.randomUUID(),crypto.randomUUID()];
 const snapshot:AgentPresence={boot_id:crypto.randomUUID(),sequence:1,applied_revision:1,sampled_at:new Date().toISOString(),coverage:'core_excludes_loopback',nodes:[{node_id:nodes[0],revision:1,members:[{member_id:a,active_ips:5},{member_id:b,active_ips:0}]},{node_id:nodes[1],revision:1,members:[{member_id:a,active_ips:2},{member_id:b,active_ips:1}]},{node_id:nodes[2],revision:1,members:[]}]};
 const result=presenceSummary(snapshot);assert.equal(result.online_members,2);
 assert.deepEqual(nodes.map(id=>result.node_counts.find(n=>n.node_id===id)!.online_members),[1,2,0]);
 assert(!JSON.stringify(result).includes(a));assert(!JSON.stringify(result).includes(b));
 assert.equal(presenceSummary({...snapshot,nodes:[]}).online_members,0);
});
