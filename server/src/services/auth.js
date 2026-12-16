import { randomBytes } from 'node:crypto';
import argon2 from 'argon2';
import { z } from 'zod';
import { userInput } from '../repositories/validation.js';
import { AppError } from '../errors/app-error.js';

const registration = userInput.omit({ passwordHash: true }).extend({
  password: z.string().min(12).max(128),
});
const login = registration.pick({ email: true, password: true });
const options = Object.freeze({ type: argon2.argon2id });

/** @param {ReturnType<typeof import('../repositories/users.js').createUserRepository>} users */
export async function createAuthService(users) {
  // Verify once even for unknown addresses to avoid a fast account-existence check.
  /** @type {string} */
  let fallbackHash;
  try {
    fallbackHash = await argon2.hash(randomBytes(32), options);
  } catch {
    throw new AppError('INTERNAL_ERROR');
  }
  return {
    /** @param {unknown} body */
    async register(body) {
      const { displayName, email, password } = registration.parse(body);
      try {
        return await users.create({
          displayName,
          email,
          passwordHash: await argon2.hash(password, options),
        });
      } catch (error) {
        if (error instanceof AppError) throw error;
        throw new AppError('INTERNAL_ERROR');
      }
    },
    /** @param {unknown} body */
    async authenticate(body) {
      const { email, password } = login.parse(body);
      try {
        const account = await users.findCredentialsByEmail(email);
        const valid = await argon2.verify(
          account?.passwordHash ?? fallbackHash,
          password,
        );
        if (!account || !valid) throw new AppError('INVALID_CREDENTIALS');
        const { id, displayName, createdAt, updatedAt } = account;
        return { id, displayName, email: account.email, createdAt, updatedAt };
      } catch (error) {
        if (error instanceof AppError) throw error;
        throw new AppError('INTERNAL_ERROR');
      }
    },
    findUser: users.findById,
  };
}
