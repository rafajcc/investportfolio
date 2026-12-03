import { z } from 'zod';

export const loginSchema = z
  .object({
    code: z
      .string()
      .trim()
      .regex(/^\d{6}$/u, 'Enter the 6-digit authenticator code.')
      .optional(),
    backupCode: z
      .string()
      .trim()
      .min(8, 'Enter a backup code.')
      .max(64, 'Backup code is too long.')
      .optional(),
  })
  .refine((value) => Number(Boolean(value.code)) + Number(Boolean(value.backupCode)) === 1, {
    message: 'Provide exactly one authentication method.',
  });

export type LoginDto = z.infer<typeof loginSchema>;
