import { z } from "zod";

export const memberBioSchema = z.string().trim().max(280);

export const avatarMaxBytes = 128 * 1024;
export const avatarMaxDimension = 256;
export const avatarHashSchema = z
  .string()
  .regex(/^[a-f0-9]{64}$/)
  .nullable()
  .default(null);
export const avatarPngSchema = z
  .string()
  .min(1)
  .max(Math.ceil(avatarMaxBytes / 3) * 4)
  .regex(/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/)
  .nullable()
  .optional();
export function memberAvatarPath(id: string, hash: string) {
  return (
    "/api/v1/members/" +
    encodeURIComponent(id) +
    "/avatar/" +
    encodeURIComponent(hash)
  );
}
