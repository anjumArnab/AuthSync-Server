import { z } from 'zod';
import { paginationShape, uidSchema } from './common';

export const accountParams = z.strictObject({
  uid: uidSchema,
});

export const linkAccountBody = z.strictObject({
  idToken: z.string().min(20),
  nickname: z.string().trim().min(1).max(50).optional(),
});

export const listAccountsQuery = z.strictObject({
  ...paginationShape,
  q: z.string().trim().max(100).optional(),
  sort: z.enum(['createdAt', 'lastUsedAt', 'displayName']).default('createdAt'),
  order: z.enum(['asc', 'desc']).default('desc'),
});

export const preferredAccountBody = z.strictObject({
  uid: uidSchema.nullable(),
});

export type AccountParams = z.infer<typeof accountParams>;
export type LinkAccountBody = z.infer<typeof linkAccountBody>;
export type ListAccountsQuery = z.infer<typeof listAccountsQuery>;
export type PreferredAccountBody = z.infer<typeof preferredAccountBody>;
