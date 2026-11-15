import { decode, encode, hasPngSignature } from "fast-png";
import { avatarMaxBytes, avatarMaxDimension } from "@palsproxy/contracts";
import { AppError } from "./errors.ts";

export type StoredAvatar = { hash: string; png: string };
const invalid = () =>
  new AppError("invalid_avatar", 400, "头像需要有效的小尺寸 PNG 图片。");

// Bound the codec's input and inflated data before decoding. Ancillary chunks are
// discarded so uploaded metadata, profiles and animation never enter storage.
export async function prepareMemberAvatar(
  base64: string,
): Promise<StoredAvatar> {
  try {
    const bytes = Uint8Array.from(atob(base64), (char) => char.charCodeAt(0));
    if (
      bytes.length > avatarMaxBytes ||
      bytes.length < 45 ||
      !hasPngSignature(bytes)
    )
      throw invalid();
    const view = new DataView(bytes.buffer);
    const width = view.getUint32(16),
      height = view.getUint32(20);
    if (
      !width ||
      !height ||
      width > avatarMaxDimension ||
      height > avatarMaxDimension ||
      bytes[24] !== 8 ||
      ![2, 6].includes(bytes[25]) ||
      bytes[26] ||
      bytes[27] ||
      bytes[28]
    )
      throw invalid();
    const chunks: Uint8Array<ArrayBuffer>[] = [bytes.slice(0, 8)];
    const compressed: Uint8Array<ArrayBuffer>[] = [];
    let offset = 8;
    let ended = false;
    while (offset + 12 <= bytes.length) {
      const length = view.getUint32(offset);
      const end = offset + 12 + length;
      if (end > bytes.length) throw invalid();
      const type = String.fromCharCode(
        ...bytes.subarray(offset + 4, offset + 8),
      );
      if (offset === 8 && (type !== "IHDR" || length !== 13)) throw invalid();
      if (type === "IHDR" && offset !== 8) throw invalid();
      if (["IHDR", "IDAT", "IEND"].includes(type))
        chunks.push(bytes.slice(offset, end));
      else if ((bytes[offset + 4] & 32) === 0) throw invalid();
      if (type === "IDAT") compressed.push(bytes.slice(offset + 8, end - 4));
      offset = end;
      if (type === "IEND") {
        if (length || offset !== bytes.length) throw invalid();
        ended = true;
        break;
      }
    }
    if (!ended || !compressed.length) throw invalid();
    const expected = height * (1 + width * (bytes[25] === 6 ? 4 : 3));
    const reader = new Blob(compressed)
      .stream()
      .pipeThrough(new DecompressionStream("deflate"))
      .getReader();
    let inflated = 0;
    try {
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        inflated += value.length;
        if (inflated > expected) throw invalid();
      }
    } finally {
      await reader.cancel();
    }
    if (inflated !== expected) throw invalid();
    const sanitized = new Uint8Array(await new Blob(chunks).arrayBuffer());
    const image = decode(sanitized, { checkCrc: true });
    const png = encode({
      width,
      height,
      data: image.data,
      depth: 8,
      channels: image.channels,
    });
    if (png.length > avatarMaxBytes) throw invalid();
    const hash = Array.from(
      new Uint8Array(
        await crypto.subtle.digest("SHA-256", new Uint8Array(png)),
      ),
      (b) => b.toString(16).padStart(2, "0"),
    ).join("");
    let binary = "";
    for (const byte of png) binary += String.fromCharCode(byte);
    return { hash, png: btoa(binary) };
  } catch {
    throw invalid();
  }
}
