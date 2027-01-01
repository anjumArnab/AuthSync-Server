import { z } from 'zod';
import { uidSchema } from './common';

export const generateTokenBody = z.strictObject({
  uid: uidSchema,
});

export type GenerateTokenBody = z.infer<typeof generateTokenBody>;
