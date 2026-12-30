import { createNoteRepository } from '../repositories/notes.js';
import { createNoteService } from '../services/notes.js';
import { noteController, validateNoteRequest } from '../controllers/notes.js';
import { AppError } from '../errors/app-error.js';
import {
  attemptLimit,
  createCsrfProtection,
  validateAuth,
} from '../middleware/security.js';
import { Router } from 'express';
import session from 'express-session';
import MongoStore from 'connect-mongo';
import { createUserRepository } from '../repositories/users.js';
import { createAuthService } from '../services/auth.js';
import { authController } from '../controllers/auth.js';
import { requireUser } from '../middleware/auth.js';

/**
 * @param {ReturnType<typeof import('../config/database.js').createDatabase>} database
 * @param {Pick<import('../config/env.js').Environment, 'NODE_ENV'|'SESSION_SECRET'>} config
 */
export async function createAuthRouter(database, config) {
  try {
    const { connection, models } = database;
    await connection
      .collection('sessions')
      .createIndex({ expires: 1 }, { expireAfterSeconds: 0 });
    const store = MongoStore.create({
      client: connection.getClient(),
      dbName: connection.name,
      autoRemove: 'disabled',
    });
    const name = 'notes.sid';
    const cookie = /** @type {const} */ ({
      httpOnly: true,
      sameSite: 'lax',
      secure: config.NODE_ENV === 'production',
      path: '/api',
    });
    const auth = await createAuthService(createUserRepository(models.User));
    const controller = authController(auth, name, cookie);
    const router = Router();
    router.use(['/auth', '/notes'], (req, res, next) => {
      if (cookie.secure && !req.secure)
        return next(new AppError('HTTPS_REQUIRED'));
      res.set('Cache-Control', 'no-store');
      next();
    });
    const { protectWrites, issueToken, protectLogout, issueLogoutToken } =
      createCsrfProtection(config.SESSION_SECRET);
    const attempts = attemptLimit(20);
    router.post(['/auth/register', '/auth/login'], attempts);
    router.use('/auth', validateAuth);
    router.use(
      ['/auth', '/notes'],
      session({
        name,
        secret: config.SESSION_SECRET,
        store,
        saveUninitialized: false,
        resave: false,
        rolling: true,
        cookie: { ...cookie, maxAge: 24 * 60 * 60 * 1000 },
      }),
    );
    router.post('/auth/logout', protectLogout, controller.logout);
    router.use(['/auth', '/notes'], protectWrites);
    const anonymousTokens = attemptLimit(60);
    const sessionTokens = attemptLimit(60, (req) => req.sessionID);
    router.get(
      '/auth/csrf',
      (req, res, next) => {
        const limit = req.session.userId ? sessionTokens : anonymousTokens;
        return limit(req, res, next);
      },
      issueToken,
    );
    const logoutTokens = attemptLimit(10, (req) => req.sessionID);
    router.get(
      '/auth/logout/csrf',
      (req, res, next) => {
        if (!req.session.userId) return next(new AppError('UNAUTHENTICATED'));
        return logoutTokens(req, res, next);
      },
      issueLogoutToken,
    );
    router.use('/notes', requireUser(auth));
    const notes = noteController(
      createNoteService(createNoteRepository(models.Note)),
    );
    router
      .route('/notes')
      .all(validateNoteRequest)
      .get(notes.list)
      .post(notes.create);
    router
      .route('/notes/:id')
      .all(validateNoteRequest)
      .get(notes.get)
      .patch(notes.update)
      .delete(notes.delete);
    router.post('/auth/register', controller.register);
    router.post('/auth/login', controller.login);
    router.get('/auth/me', requireUser(auth), controller.me);
    return router;
  } catch (error) {
    throw new Error('I could not initialize authentication.', { cause: error });
  }
}
