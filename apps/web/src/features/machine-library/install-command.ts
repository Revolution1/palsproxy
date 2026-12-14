const digest = import.meta.env.VITE_AGENT_INSTALL_SHA;
export const bundledAgent = Boolean(digest && /^[a-f0-9]{64}$/.test(digest));

export function installCommand(origin: string, machine: string, token: string) {
  if (
    !bundledAgent ||
    !/^https:\/\/[a-zA-Z0-9.-]+(:[0-9]+)?$/.test(origin) ||
    !/^[a-f0-9-]{36}$/.test(machine) ||
    !/^pe_[a-f0-9]{64}$/.test(token)
  )
    throw new Error("Invalid Agent installation parameters");
  // Bash printf is a builtin. Only the installer receives the token via stdin.
  return [
    "(set +x; set -eu",
    "d=$(mktemp -d)",
    "trap 'rm -rf \"$d\"' EXIT",
    'cd "$d"',
    `curl -fsS '${origin}/downloads/agent/install.sh' -o install.sh`,
    `echo '${digest}  install.sh' | sha256sum -c -`,
    `printf '%s\\n' '${token}' | bash install.sh '${origin}' '${machine}')`,
  ].join("; ");
}
