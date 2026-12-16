import { createHmac } from 'node:crypto';
import cors from 'cors';
import { csrfSync } from 'csrf-sync';
import { rateLimit } from 'express-rate-limit';
import { z } from 'zod';
import { AppError } from '../errors/app-error.js';
import {
  objectId,
  pagination,
  noteInput,
  noteUpdate,
} from '../repositories/validation.js';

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
    allowedHeaders: ['Content-Type', 'X-CSRF-Token'],
    exposedHeaders: ['X-Request-Id', 'Retry-After'],
  });
}

/** @param {number} limit */
export function attemptLimit(limit) {
  return rateLimit({
    windowMs: 15 * 60 * 1000,
    limit,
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

  return { protectWrites, issueToken };
}

const empty = z.strictObject({});
const positive = z
  .string()
  .regex(/^[1-9]\d*$/)
  .transform(Number);
const listQuery = z
  .strictObject({ page: positive.optional(), pageSize: positive.optional() })
  .pipe(pagination);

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

/** @type {import('express').RequestHandler} */
export const validateNote = (req, res, next) => {
  const id =
    req.params.id === undefined ? undefined : objectId.parse(req.params.id);
  const listing = !id && ['GET', 'HEAD'].includes(req.method);
  const query = listing ? listQuery.parse(req.query) : empty.parse(req.query);
  const schema =
    req.method === 'POST'
      ? noteInput
      : req.method === 'PATCH'
        ? noteUpdate
        : empty;
  const input = schema.parse(req.body === undefined ? {} : req.body);
  if (!res.locals.user) throw new AppError('UNAUTHENTICATED');
  res.locals.noteRequest = { ownerId: res.locals.user.id, id, query, input };
  return next();
};
