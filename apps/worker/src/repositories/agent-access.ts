// Authentication predicate reused in reads and final task transitions.
export const agentMachineIdentitySQL="SELECT c.machine_id FROM machine_credentials c JOIN machines m ON m.id=c.machine_id JOIN members owner ON owner.id=m.owner_id WHERE c.token_hash=? AND c.revoked_at IS NULL AND m.enrollment_state='paired' AND owner.status='active'";
