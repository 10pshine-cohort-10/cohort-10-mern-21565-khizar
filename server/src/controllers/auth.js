import { promisify } from 'node:util';
import { AppError } from '../errors/app-error.js';

/**
 * @param {Awaited<ReturnType<typeof import('../services/auth.js').createAuthService>>} auth
 * @param {string} name
 * @param {import('express').CookieOptions} cookie
 * @returns {Record<'register'|'login'|'me'|'logout', import('express').RequestHandler>}
 */
export function authController(auth, name, cookie) {
  return {
    async register(req, res) {
      const user = await auth.register(req.body);
      req.log.info({ event: 'registration_success' }, 'I created an account.');
      res.status(201).json({ user });
    },
    async login(req, res) {
      try {
        const user = await auth.authenticate(req.body);
        await promisify(req.session.regenerate.bind(req.session))();
        req.session.userId = user.id;
        await promisify(req.session.save.bind(req.session))();
        req.log.info({ event: 'login_success' }, 'I signed in.');
        res.json({ user });
      } catch (error) {
        if (error instanceof AppError && error.code === 'INVALID_CREDENTIALS') {
          req.log.warn(
            { event: 'login_rejected' },
            'I rejected a sign-in attempt.',
          );
        }
        throw error;
      }
    },
    me(_req, res) {
      res.json({ user: res.locals.user });
    },
    async logout(req, res) {
      await promisify(req.session.destroy.bind(req.session))();
      res.clearCookie(name, cookie);
      req.log.info({ event: 'logout_success' }, 'I signed out.');
      res.sendStatus(204);
    },
  };
}
