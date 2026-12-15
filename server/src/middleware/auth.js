import { AppError } from '../errors/app-error.js';

/** @param {Awaited<ReturnType<typeof import('../services/auth.js').createAuthService>>} auth
 * @returns {import('express').RequestHandler}
 */
export function requireUser(auth) {
  return async (req, res, next) => {
    try {
      const id = req.session?.userId;
      const user = id && (await auth.findUser(id));
      if (!user) throw new AppError('UNAUTHENTICATED');
      res.locals.user = user;
      next();
    } catch (error) {
      next(error);
    }
  };
}
