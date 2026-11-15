import type {AgentPresence} from '@palsproxy/contracts';
/** Distinct observed members across nodes, not a sum of per-node IP counts. */
export function presenceSummary(snapshot:AgentPresence){
 const members=new Set<string>();
 const nodes=snapshot.nodes.map(node=>{
  const active=new Set(node.members.filter(m=>m.active_ips>0).map(m=>m.member_id));
  for(const id of active)members.add(id);
  return {node_id:node.node_id,revision:node.revision,online_members:active.size};
 }).sort((a,b)=>a.node_id.localeCompare(b.node_id));
 return {online_members:members.size,node_counts:nodes};
}
