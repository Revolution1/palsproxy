import {
  convertV4MiniflareOptions,
  Miniflare,
  type V4MiniflareOptions,
} from "miniflare";

// Keep legacy test fixtures on the official adapter while running workerd via Miniflare 5.
export function createTestWorker(options: V4MiniflareOptions) {
  return new Miniflare(convertV4MiniflareOptions(options));
}
