import type { CertificateWorkflowRunner } from "./certificate-workflow-runner.ts";
/** Cancellation only recovers original outcomes and removes the exact recorded TXT. */
export async function cancelCertificateWorkflow(
  runner: CertificateWorkflowRunner,
  id: string,
) {
  const repo = runner.repo;
  const a = await repo.claimCleanup(id, runner.issuer.binding());
  if (!a) return;
  try {
    let f = await repo.facts(a);
    const args = [a, f.machine_id, f.node_id, id] as const;
    if (f.order_state === "submitted")
      await runner.order.execute(...args, "recover");
    if (f.challenge_state === "submitted" || f.challenge_state === "accepted")
      await runner.challenge.recover(...args);
    if (f.issuance_state === "submitted")
      await runner.issuance.execute(...args, "recover");
    f = await repo.facts(a);
    if (
      f.order_state === "submitted" ||
      f.challenge_state === "submitted" ||
      f.challenge_state === "accepted" ||
      f.issuance_state === "submitted"
    ) {
      await repo.release(a, 60);
      return;
    }
    if (f.txt_state === "submitting" || f.txt_state === "cleanup_submitting") {
      await runner.txt.recover(...args);
      f = await repo.facts(a);
    }
    if (f.txt_state === "present") {
      await runner.txt.cleanup(...args);
      f = await repo.facts(a);
    }
    if (
      f.txt_state === "submitting" ||
      f.txt_state === "present" ||
      f.txt_state === "cleanup_submitting"
    ) {
      await repo.release(a, 60);
      return;
    }
    await repo.finish(a);
  } catch {
    await repo.stop(a);
  }
}
