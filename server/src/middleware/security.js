import { createHmac } from 'node:crypto';
import cors from 'cors';
import { csrfSync } from 'csrf-sync';
import { rateLimit } from 'express-rate-limit';
import { z } from 'zod';
import { AppError } from '../errors/app-error.js';

/** @param {string} clientOrigin */
export function browserPolicy(clientOrigin) {
  return cors({
    origin(origin, done) {
      if (origin === undefined) return done(null, false);
      if (origin !== clientOrigin) return done(new AppError('ORIGIN_DENIED'));
      done(null, clientOrigin);
    },
    credentials: true,
    methods: ['GET', 'POST', 'PATCH', 'DELETE'],
    allowedHeaders: [
      'Content-Type',
      'X-CSRF-Token',
      'X-Expected-User-Id',
      'X-Expected-Revision',
    ],
    exposedHeaders: ['X-Request-Id', 'Retry-After'],
  });
}

/**
 * @param {number} limit
 * @param {(req: import('express').Request) => string} [keyGenerator]
 */
export function attemptLimit(limit, keyGenerator) {
  return rateLimit({
    windowMs: 15 * 60 * 1000,
    limit,
    ...(keyGenerator ? { keyGenerator } : {}),
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    handler: (_req, _res, next) => next(new AppError('RATE_LIMITED')),
  });
}

/**
 * @param {string} secret
 */
export function createCsrfProtection(secret) {
  const {
    csrfSynchronisedProtection,
    invalidCsrfTokenError,
    generateToken,
    getTokenFromState,
  } = csrfSync({
    getTokenFromState(req) {
      if (!req.session.userId) return req.session.csrfToken;
      // Login rotates the session ID. Derive a stable token without writing
      // an authenticated snapshot that could outlive a concurrent logout.
      return createHmac('sha256', secret)
        .update('csrf:v1:')
        .update(req.sessionID)
        .digest('hex');
    },
  });

  /** @type {import('express').RequestHandler} */
  const protectWrites = (req, res, next) => {
    return csrfSynchronisedProtection(req, res, (error) => {
      next(
        error === invalidCsrfTokenError ? new AppError('INVALID_CSRF') : error,
      );
    });
  };

  /** @type {import('express').RequestHandler} */
  const issueToken = (req, res, next) => {
    const existing = getTokenFromState(req);
    if (existing) return res.json({ csrfToken: existing });
    const csrfToken = generateToken(req);
    return req.session.save((error) => {
      if (error) {
        req.session.destroy(() => next(new AppError('DATABASE_UNAVAILABLE')));
        return;
      }
      res.json({ csrfToken });
    });
  };

  // Tokens from the separate logout budget must not authorize ordinary writes.
  const logout = csrfSync({
    getTokenFromState(req) {
      if (!req.session.userId) return undefined;
      return createHmac('sha256', secret)
        .update('csrf:logout:v1:')
        .update(req.sessionID)
        .digest('hex');
    },
  });

  /** @type {import('express').RequestHandler} */
  const issueLogoutToken = (req, res, next) => {
    const csrfToken = logout.getTokenFromState(req);
    if (!csrfToken) return next(new AppError('UNAUTHENTICATED'));
    return res.json({ csrfToken });
  };

  /** @type {import('express').RequestHandler} */
  const protectLogout = (req, res, next) => {
    // Existing clients may already have a valid general session token.
    if (logout.isRequestValid(req)) return next();
    return protectWrites(req, res, next);
  };

  return { protectWrites, issueToken, protectLogout, issueLogoutToken };
}

const empty = z.strictObject({});

/** @type {import('express').RequestHandler} */
export const validateAuth = (req, _res, next) => {
  empty.parse(req.query);
  if (
    req.method !== 'POST' ||
    req.path.toLowerCase().replace(/\/$/, '') === '/logout'
  ) {
    empty.parse(req.body === undefined ? {} : req.body);
  }
  return next();
};
