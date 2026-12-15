import { randomBytes } from "node:crypto";
import { writeFileSync } from "node:fs";
import { isAbsolute, relative, sep } from "node:path";

const path = process.argv[2];
if (
  !path ||
  !isAbsolute(path) ||
  !path.endsWith(".json") ||
  !relative(process.cwd(), path).startsWith(".." + sep)
)
  throw new Error(
    "Provide an absolute .json path outside the checkout in a private directory",
  );
writeFileSync(
  path,
  JSON.stringify(
    {
      SUPABASE_SECRET_KEY: "",
      DATA_ENCRYPTION_KEY: randomBytes(32).toString("hex"),
      SETUP_SECRET: randomBytes(32).toString("hex"),
    },
    null,
    2,
  ) + "\n",
  { flag: "wx", mode: 0o600 },
);
console.log(
  "Created first-install secrets. Back up privately before publishing.",
);
