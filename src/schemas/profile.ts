import { z } from 'zod';
import { uidSchema } from './common';

export const profileParams = z.strictObject({
  uid: uidSchema,
});

export const patchProfileBody = z
  .strictObject({
    displayName: z.string().trim().min(1).max(100).nullable(),
    photoURL: z.url({ protocol: /^https?$/ }).max(2048).nullable(),
  })
  .partial()
  .refine((data) => data.displayName !== undefined || data.photoURL !== undefined, {
    message: 'At least one field is required',
  });

export type ProfileParams = z.infer<typeof profileParams>;
export type PatchProfileBody = z.infer<typeof patchProfileBody>;
