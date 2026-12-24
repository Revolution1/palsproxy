import { mkdirSync, realpathSync, writeFileSync } from "node:fs";
import { basename, dirname, isAbsolute, join, relative, sep } from "node:path";
import { randomBytes } from "node:crypto";

export function createInstance(path, mode = "github") {
  if (
    !path ||
    !isAbsolute(path) ||
    !["github", "password", "both"].includes(mode)
  )
    throw Error(
      "Usage: node skills/palsproxy-deploy/scripts/init-instance.mjs /private/path [github|password|both]",
    );
  const dir = join(realpathSync(dirname(path)), basename(path));
  if (import.meta.main && !relative(process.cwd(), dir).startsWith(".." + sep))
    throw Error("Choose a new directory outside the checkout");
  mkdirSync(dir, { mode: 0o700 });
  function save(name, value) {
    writeFileSync(
      join(dir, name),
      typeof value === "string" ? value : JSON.stringify(value, null, 2) + "\n",
      { flag: "wx", mode: 0o600 },
    );
  }
  save("migration.env", "DATABASE_URL=\n");
  save("instance.json", {
    CLOUDFLARE_ACCOUNT_ID: "",
    INSTANCE_NAME: "",
    INSTANCE_ORIGIN: "",
    INSTANCE_SUPABASE_URL: "",
    INSTANCE_AUTH: mode,
    INSTANCE_AUTH_REVISION: "1",
    INSTANCE_SCRIPT_EXECUTION_ENABLED: "false",
  });
  save("install.json", {
    SUPABASE_SECRET_KEY: "",
    DATA_ENCRYPTION_KEY: randomBytes(32).toString("hex"),
    SETUP_SECRET: randomBytes(32).toString("hex"),
    ...(mode === "password"
      ? {}
      : { GITHUB_CLIENT_ID: "", GITHUB_CLIENT_SECRET: "" }),
  });
  console.log(
    "Created instance.json, migration.env and install.json. Fill the empty fields privately, add supabase-ca.crt, and back up before use.",
  );
}
if (import.meta.main) createInstance(...process.argv.slice(2));
