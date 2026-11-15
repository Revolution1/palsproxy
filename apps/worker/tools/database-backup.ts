import { backupLocalDatabase, restoreLocalDatabase } from "./local-backup.ts";
try {
  const [command, source, target, ...extra] = process.argv.slice(2);
  if (
    !source ||
    !target ||
    extra.length ||
    !["backup", "restore"].includes(command)
  )
    throw Error("usage_database_backup_backup_or_restore_source_target");
  if (command === "backup") await backupLocalDatabase(source, target);
  else await restoreLocalDatabase(source, target);
  console.log(JSON.stringify({ operation: command, status: "complete" }));
} catch (error) {
  const known =
    error instanceof Error &&
    /^(backup_[a-z_]+|usage_[a-z_]+)$/.test(error.message);
  const code = (error as NodeJS.ErrnoException).code;
  console.error(
    JSON.stringify({
      error: known
        ? error.message
        : code === "EEXIST"
          ? "backup_target_exists"
          : code === "ENOENT"
            ? "backup_path_missing"
            : "local_backup_failed",
    }),
  );
  process.exitCode = 1;
}
