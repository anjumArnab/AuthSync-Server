import { z } from 'zod';

/** Firebase UID: non-empty, at most 128 chars, no whitespace. */
export const uidSchema = z
  .string()
  .trim()
  .min(1, 'UID is required')
  .max(128, 'UID must be at most 128 characters')
  .regex(/^\S+$/, 'UID must not contain whitespace');

export const paginationShape = {
  limit: z.coerce.number().int().min(1).max(100).default(20),
  offset: z.coerce.number().int().min(0).default(0),
};
