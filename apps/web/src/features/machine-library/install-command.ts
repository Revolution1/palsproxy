export const bundledAgent = import.meta.env.VITE_BUNDLED_AGENT === "1";

export function installCommand(origin: string, machine: string, token: string) {
  if (
    !bundledAgent ||
    !/^https:\/\/[a-zA-Z0-9.-]+(:[0-9]+)?$/.test(origin) ||
    !/^[a-f0-9-]{36}$/.test(machine) ||
    !/^pe_[a-f0-9]{64}$/.test(token)
  )
    throw new Error("Invalid Agent installation parameters");
  return `curl -fsS '${origin}/downloads/agent/install.sh' | bash -s -- '${origin}' '${machine}' '${token}'`;
}
