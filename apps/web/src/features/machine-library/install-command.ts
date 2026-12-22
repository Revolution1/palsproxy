export const bundledAgent = import.meta.env.VITE_BUNDLED_AGENT === "1";

export function installCommand(
  origin: string,
  token: string,
  kind: "agent" | "egress" = "agent",
  downloader: "wget" | "curl" = kind === "egress" ? "wget" : "curl",
) {
  const proxy = kind === "egress";
  if (
    !bundledAgent ||
    !/^https:\/\/[a-zA-Z0-9.-]+(:[0-9]+)?$/.test(origin) ||
    !(proxy ? /^px_[A-Za-z0-9_-]{64}$/ : /^pe_[A-Za-z0-9_-]{64}$/).test(token)
  )
    throw new Error("Invalid installation parameters");
  const download = downloader === "wget" ? "wget -O-" : "curl -fsS";
  const shell = proxy ? "sh" : "bash";
  return `${download} '${origin}/api/install/${kind}.sh' | ${shell} -s -- '${token}'`;
}
