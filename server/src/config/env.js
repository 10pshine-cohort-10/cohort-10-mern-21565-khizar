import { z } from 'zod';

const environmentSchema = z
  .object({
    NODE_ENV: z
      .enum(['development', 'test', 'production'])
      .default('development'),
    TRUSTED_PROXY_IP: z.union([z.ipv4(), z.ipv6()]).optional(),
    SESSION_SECRET: z.string().trim().min(32),
    MONGODB_URI: z
      .string()
      .trim()
      .regex(/^mongodb(?:\+srv)?:\/\/[^\s]+$/),
    HOST: z.string().trim().min(1).default('127.0.0.1'),
    PORT: z.coerce.number().int().min(1).max(65535).default(3000),
    LOG_LEVEL: z
      .enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'])
      .default('info'),
  })
  .refine(
    (env) => env.NODE_ENV !== 'production' || Boolean(env.TRUSTED_PROXY_IP),
    { path: ['TRUSTED_PROXY_IP'] },
  );

/**
 * @typedef {Readonly<import("zod").infer<typeof environmentSchema>>} Environment
 */

/**
 * @param {Record<string, unknown>} environment
 * @returns {Environment}
 */
export function parseEnvironment(environment) {
  const result = environmentSchema.safeParse(environment);

  if (!result.success) {
    const fields = [
      ...new Set(result.error.issues.map((issue) => issue.path[0])),
    ];
    throw new Error(
      `I cannot start with invalid environment settings: ${fields.join(', ')}`,
    );
  }

  return Object.freeze(result.data);
}
