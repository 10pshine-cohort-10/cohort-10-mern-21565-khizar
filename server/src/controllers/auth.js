import { promisify } from 'node:util';
import { objectId } from '../repositories/validation.js';
import { AppError } from '../errors/app-error.js';

/**
 * @param {Awaited<ReturnType<typeof import('../services/auth.js').createAuthService>>} auth
 * @param {string} name
 * @param {import('express').CookieOptions} cookie
 * @returns {Record<'register'|'login'|'me'|'logout', import('express').RequestHandler>}
 */
export function authController(auth, name, cookie) {
  return {
    async register(req, res, next) {
      try {
        const user = await auth.register(req.body);
        req.log.info(
          { event: 'registration_success' },
          'I created an account.',
        );
        res.status(201).json({ user });
      } catch (error) {
        next(error);
      }
    },
    async login(req, res, next) {
      try {
        const user = await auth.authenticate(req.body);
        await promisify(req.session.regenerate.bind(req.session))();
        req.session.userId = user.id;
        try {
          await promisify(req.session.save.bind(req.session))();
        } catch (error) {
          // destroy detaches the session before the error response can retry the write.
          try {
            await promisify(req.session.destroy.bind(req.session))();
          } catch {
            req.log.error(
              { event: 'session_cleanup_failed' },
              'I could not remove a failed login session.',
            );
          }
          return next(error);
        }
        req.log.info({ event: 'login_success' }, 'I signed in.');
        res.json({ user });
      } catch (error) {
        if (error instanceof AppError && error.code === 'INVALID_CREDENTIALS') {
          req.log.warn(
            { event: 'login_rejected' },
            'I rejected a sign-in attempt.',
          );
        }
        next(error);
      }
    },
    me(_req, res) {
      const { user } = res.locals;
      if (!user) throw new AppError('UNAUTHENTICATED');
      res.json({ user });
    },
    async logout(req, res, next) {
      try {
        if (!req.session.userId) throw new AppError('UNAUTHENTICATED');
        const expected = objectId.parse(req.get('X-Expected-User-Id'));
        if (expected.toLowerCase() !== req.session.userId)
          throw new AppError('ACCOUNT_CHANGED');
        await promisify(req.session.destroy.bind(req.session))();
        res.clearCookie(name, cookie);
        req.log.info({ event: 'logout_success' }, 'I signed out.');
        res.sendStatus(204);
      } catch (error) {
        next(error);
      }
    },
  };
}
