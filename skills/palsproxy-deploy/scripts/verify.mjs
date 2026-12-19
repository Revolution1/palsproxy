import { createHash } from "node:crypto";
const [address, mode = "github"] = process.argv.slice(2);
const origin = new URL(address);
if (
  origin.protocol !== "https:" ||
  origin.origin !== address ||
  !["github", "password", "both"].includes(mode)
)
  throw new Error("Usage: verify.mjs https://host [github|password|both]");
async function get(path) {
  const response = await fetch(new URL(path, origin), {
    redirect: "error",
    signal: AbortSignal.timeout(15000),
  });
  if (!response.ok) throw new Error(path + " HTTP " + response.status);
  return response;
}
if (!(await get("/")).headers.get("content-type")?.includes("text/html"))
  throw new Error("Missing site HTML");
const release = await (await get("/release.json")).json();
const cap = await (await get("/api/v1/capabilities")).json();
if (
  !["stable", "preview"].includes(release.channel) ||
  !/^[a-f0-9]{40}$/.test(release.commit) ||
  !release.version ||
  release.version !== cap.release ||
  !Number.isFinite(Date.parse(cap.uploaded_at)) ||
  release.agent_version !== cap.bundled_agent_version ||
  (release.channel === "stable" &&
    (release.dirty || release.version.includes("-")))
)
  throw Error("Panel and Worker release mismatch");
if (release.agent_version !== null) {
  const agent = await (await get("/downloads/agent/release.json")).json();
  if (
    !agent.version ||
    agent.version !== release.agent_version ||
    !/^[a-f0-9]{40}$/.test(agent.commit) ||
    agent.commit !== (release.agent_commit ?? release.commit) ||
    agent.channel !== release.channel ||
    (agent.channel === "stable" && agent.version.includes("-")) ||
    !["amd64", "arm64", "source"].every((arch) =>
      /^[a-f0-9]{64}$/.test(agent.sha256?.[arch]),
    )
  )
    throw Error("Agent release mismatch");
  const source = await get("/downloads/agent/palsproxy-agent-source.tar.gz");
  const hash = createHash("sha256");
  for await (const chunk of source.body) hash.update(chunk);
  if (hash.digest("hex") !== agent.sha256.source)
    throw Error("Agent source checksum mismatch");
}
console.log(
  "PalsProxy",
  release.version,
  release.channel,
  release.commit,
  release.dirty ? "(dirty)" : "",
  "Agent",
  release.agent_version ?? "not bundled",
  release.agent_commit ?? "",
);
const status = await (await get("/api/v1/system/status")).json();
if (
  typeof status.initialized !== "boolean" ||
  (!status.initialized && status.setup_available !== true)
)
  throw new Error("Invalid system status or missing setup secret");
const auth = await (await get("/api/v1/auth/methods")).json();
for (const method of ["github", "password"]) {
  const expected = mode === "both" || method === mode;
  if (auth[method]?.enabled !== expected || auth[method]?.ready !== expected)
    throw new Error(method + " login configuration mismatch");
}
if (typeof auth.owner_binding_required !== "boolean")
  throw new Error("Invalid owner status");
console.log(
  !status.initialized
    ? "Setup required"
    : auth.owner_binding_required
      ? "Owner binding required"
      : "Initialized. Confirm login separately.",
);
