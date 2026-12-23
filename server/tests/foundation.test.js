import { expect } from 'chai';
import request from 'supertest';
import { createLogger } from '../src/config/logger.js';
import { createApp } from '../src/app.js';
import { parseEnvironment as parse } from '../src/config/env.js';

/** @param {Record<string, unknown>} values */
const parseEnvironment = (values) =>
  parse({
    SESSION_SECRET: 's'.repeat(32),
    MONGODB_URI: 'mongodb://127.0.0.1:27017/notes_test',
    ...values,
  });

describe('Application foundation', () => {
  it('serves an uncached health response without framework identification', async () => {
    /** @type {import("./types.js").TestResponse<{ status: "ok" }>} */
    const response = await request(
      createApp({ logger: createLogger({ level: 'silent' }) }),
    )
      .get('/api/health')
      .expect('Content-Type', /json/)
      .expect('Cache-Control', 'no-store')
      .expect(200);

    expect(response.body).to.deep.equal({ status: 'ok' });
    expect(response.headers).not.to.have.property('x-powered-by');
  });

  it('allows credentialed preflight only for the configured browser origin', async () => {
    const clientOrigin = 'https://notes.example.com';
    const app = createApp({
      clientOrigin,
      logger: createLogger({ level: 'silent' }),
    });
    try {
      await request(app)
        .options('/api/auth/login')
        .set('Origin', clientOrigin)
        .set('Access-Control-Request-Method', 'POST')
        .set(
          'Access-Control-Request-Headers',
          'X-CSRF-Token, X-Expected-User-Id',
        )
        .expect('Access-Control-Allow-Origin', clientOrigin)
        .expect('Access-Control-Allow-Credentials', 'true')
        .expect('Access-Control-Allow-Headers', /X-CSRF-Token/i)
        .expect('Access-Control-Allow-Headers', /X-Expected-User-Id/i)
        .expect(204);
      for (const origin of [
        'null',
        'https://notes.example.com.other.test',
        'http://notes.example.com',
      ]) {
        const denied = await request(app)
          .post('/api/auth/login')
          .set('Origin', origin)
          .expect(403);
        expect(denied.headers).not.to.have.property(
          'access-control-allow-origin',
        );
        expect(denied.body.error.code).to.equal('ORIGIN_DENIED');
      }
      await request(app)
        .get('/api/health')
        .expect('X-Content-Type-Options', 'nosniff')
        .expect('X-Frame-Options', 'SAMEORIGIN')
        .expect(200);
    } catch (error) {
      throw new Error('Browser policy failed', { cause: error });
    }
  });

  it('returns not found for unknown routes', async () => {
    await request(createApp({ logger: createLogger({ level: 'silent' }) }))
      .get('/api/missing')
      .expect(404);
  });
});

describe('Environment configuration', () => {
  it('provides local defaults without requiring future module secrets', () => {
    expect(parseEnvironment({})).to.deep.equal({
      SESSION_SECRET: 's'.repeat(32),
      MONGODB_URI: 'mongodb://127.0.0.1:27017/notes_test',
      NODE_ENV: 'development',
      HOST: '127.0.0.1',
      PORT: 3000,
      LOG_LEVEL: 'info',
    });
  });

  it('reads explicit settings and excludes unrelated environment values', () => {
    const config = parseEnvironment({
      NODE_ENV: 'production',
      TRUSTED_PROXY_IP: '127.0.0.1',
      CLIENT_ORIGIN: 'https://notes.example.com',
      HOST: '0.0.0.0',
      PORT: '8080',
      UNRELATED_SECRET: 'never-return-this',
    });

    expect(config).to.deep.equal({
      SESSION_SECRET: 's'.repeat(32),
      MONGODB_URI: 'mongodb://127.0.0.1:27017/notes_test',
      NODE_ENV: 'production',
      TRUSTED_PROXY_IP: '127.0.0.1',
      CLIENT_ORIGIN: 'https://notes.example.com',
      HOST: '0.0.0.0',
      PORT: 8080,
      LOG_LEVEL: 'info',
    });
    expect(Object.isFrozen(config)).to.equal(true);
  });

  for (const port of ['', 'abc', '0', '-1', '65536', '3.5']) {
    it(`rejects invalid port ${JSON.stringify(port)}`, () => {
      expect(() => parseEnvironment({ PORT: port })).to.throw(
        'I cannot start with invalid environment settings: PORT',
      );
    });
  }

  it('rejects invalid modes without leaking their values', () => {
    expect(() =>
      parseEnvironment({ NODE_ENV: 'sensitive-invalid-value' }),
    ).to.throw(/^I cannot start with invalid environment settings: NODE_ENV$/);
  });

  it('requires a MongoDB URI without exposing invalid values', () => {
    for (const uri of [undefined, '', 'https://private-secret', 'mongodb://']) {
      expect(() => parseEnvironment({ MONGODB_URI: uri })).to.throw(
        /^I cannot start with invalid environment settings: MONGODB_URI$/,
      );
    }
  });

  it('requires a session secret without printing it', () => {
    for (const SESSION_SECRET of [
      undefined,
      'short-private-value',
      ' '.repeat(32),
    ]) {
      expect(() => parseEnvironment({ SESSION_SECRET })).to.throw(
        /^I cannot start with invalid environment settings: SESSION_SECRET$/,
      );
    }
  });

  it('requires an exact HTTPS client origin in production', () => {
    for (const CLIENT_ORIGIN of [
      undefined,
      '*',
      'null',
      'https://example.com/path',
      'http://example.com',
      'https://user@example.com',
    ]) {
      expect(() =>
        parseEnvironment({
          NODE_ENV: 'production',
          TRUSTED_PROXY_IP: '127.0.0.1',
          CLIENT_ORIGIN,
        }),
      ).to.throw('CLIENT_ORIGIN');
    }
  });

  it('requires a single proxy address in production', () => {
    for (const TRUSTED_PROXY_IP of [undefined, 'true', '0.0.0.0/0', '1']) {
      expect(() =>
        parseEnvironment({ NODE_ENV: 'production', TRUSTED_PROXY_IP }),
      ).to.throw('TRUSTED_PROXY_IP');
    }
  });

  it('rejects an empty host', () => {
    expect(() => parseEnvironment({ HOST: ' ' })).to.throw(
      'I cannot start with invalid environment settings: HOST',
    );
  });

  it('accepts a configured log level and rejects unknown levels', () => {
    expect(parseEnvironment({ LOG_LEVEL: 'warn' }).LOG_LEVEL).to.equal('warn');
    expect(() => parseEnvironment({ LOG_LEVEL: 'verbose' })).to.throw(
      'I cannot start with invalid environment settings: LOG_LEVEL',
    );
  });
});
