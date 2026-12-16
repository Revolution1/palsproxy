import { z } from "zod";

export const memberBioSchema = z.string().trim().max(280);
export const avatarUrlSchema = z
  .string()
  .regex(
    /^https:\/\/avatars\.githubusercontent\.com\/u\/[1-9][0-9]{0,15}\?s=128$/,
  )
  .nullable()
  .default(null);
