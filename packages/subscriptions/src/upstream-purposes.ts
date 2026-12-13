export const upstreamPurposes = [
  { id: "ai", name: "AI candidates", labels: new Set(["ai", "openai", "chatgpt", "人工智能", "ai服务"]) },
  { id: "gaming", name: "Gaming candidates", labels: new Set(["game", "gaming", "游戏", "游戏加速"]) },
  { id: "streaming", name: "Streaming candidates", labels: new Set(["streaming", "media", "netflix", "流媒体", "奈飞"]) },
] as const;

export function upstreamPurpose(label: string) {
  const normalized = label.normalize("NFKC").toLowerCase()
    .replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, "")
    .replace(/\s+/g, "");
  return upstreamPurposes.find((purpose) => purpose.labels.has(normalized));
}
