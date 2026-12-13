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
