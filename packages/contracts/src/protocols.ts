import { z } from "zod";
export const sourceProtocolNames = [
  "ss",
  "trojan",
  "vmess",
  "vless",
  "http",
  "socks",
  "anytls",
  "hysteria2",
  "tuic",
  "hysteria",
  "mieru",
  "naive",
] as const;
export const sourceProtocolSchema = z.enum(sourceProtocolNames);
