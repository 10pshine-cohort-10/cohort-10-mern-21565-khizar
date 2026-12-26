import { mock } from 'node:test';
import MongoStore from 'connect-mongo';
import { rejects } from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { Writable } from 'node:stream';
import { expect } from 'chai';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { createDatabase } from '../src/config/database.js';
import { createLogger } from '../src/config/logger.js';
import { createAuthRouter } from '../src/routes/auth.js';
import { createAuthService } from '../src/services/auth.js';
import { setupDatabase } from './helpers/database.js';

/** @param {string} context @param {unknown} error */
function testFailure(context, error) {
  if (error instanceof Error) {
    if (error.name !== 'AssertionError')
      error.message = context + ' — ' + error.message;
    return error;
  }
  return new Error(context, { cause: error });
}

const config = /** @type {const} */ ({
  NODE_ENV: 'test',
  SESSION_SECRET: randomBytes(32).toString('hex'),
});
const credentials = {
  email: 'private@example.com',
  password: 'private-password',
};
const account = { ...credentials, displayName: 'My name' };

describe('Authentication service', () => {
  it('rejects unexpected registration fields before writing to the repository', async () => {
    try {
      let called = false;
      const service = await createAuthService({
        create() {
          called = true;
          return Promise.reject(new Error('Unexpected write'));
        },
        findById() {
          return Promise.resolve(null);
        },
        findByEmail() {
          return Promise.resolve(null);
        },
        findCredentialsByEmail() {
          return Promise.resolve(null);
        },
      });
      await rejects(service.register({ ...account, role: 'admin' }), {
        name: 'ZodError',
      });
      expect(called).to.equal(false);
    } catch (error) {
      throw testFailure('Service validation failed', error);
    }
  });
});

describe('Authentication API', function () {
  this.timeout(120000);
  /** @type {Awaited<ReturnType<typeof setupDatabase>>} */
  let fixture;
  /** @type {import('express').Express} */
  let app;
  let logs = '';
  const logger = createLogger({
    destination: new Writable({
      write(chunk, _encoding, done) {
        logs += chunk.toString();
        done();
      },
    }),
  });
  before(async () => {
    try {
      fixture = await setupDatabase();
    } catch (error) {
      throw testFailure('Database setup failed', error);
    }
  });
  beforeEach(async () => {
    try {
      app = createApp({
        logger,
        routes: await createAuthRouter(fixture.database, config),
      });
    } catch (error) {
      throw testFailure('Authentication setup failed', error);
    }
  });
  after(() => fixture?.cleanup());
  beforeEach(async () => {
    try {
      await fixture.database.connection.collection('sessions').deleteMany({});
      await fixture.database.models.User.deleteMany({});
      logs = '';
    } catch (error) {
      throw testFailure('Database reset failed', error);
    }
  });

  /** @param {import('express').Express} [target] */
  async function csrf(cookie = '', target = app, secure = false) {
    try {
      const response = await request(target)
        .get('/api/auth/csrf')
        .set('Cookie', cookie)
        .set('X-Forwarded-Proto', secure ? 'https' : 'http')
        .expect('Cache-Control', 'no-store')
        .expect(200);
      const token = String(response.body.csrfToken);
      expect(token).to.match(/^[a-f0-9]+$/);
      return {
        Cookie: String(response.headers['set-cookie'][0]).split(';')[0],
        'X-CSRF-Token': token,
      };
    } catch (error) {
      throw testFailure('CSRF setup failed', error);
    }
  }
  /** @type {Awaited<ReturnType<typeof csrf>>} */
  let headers;
  beforeEach(() =>
    csrf().then((value) => {
      headers = value;
    }),
  );

  function register() {
    return request(app)
      .post('/api/auth/register')
      .set(headers)
      .send(account)
      .expect(201);
  }
  async function login(cookie = '') {
    try {
      const result = await request(app)
        .post('/api/auth/login')
        .set(cookie ? await csrf(cookie) : headers)
        .send(credentials)
        .expect(200);
      expect(result.body.user).not.to.have.property('passwordHash');
      const header = result.headers['set-cookie'][0];
      expect(header)
        .to.include('HttpOnly')
        .and.include('SameSite=Lax')
        .and.include('Path=/api')
        .and.include('Expires=');
      return String(header).split(';')[0];
    } catch (error) {
      throw testFailure('Login helper failed', error);
    }
  }
  it('registers without signing in and stores only a hash', async () => {
    try {
      const result = await register();
      expect(result.headers['set-cookie'][0]).to.include(headers.Cookie);
      expect(result.body.user).to.have.keys(
        'id',
        'displayName',
        'email',
        'createdAt',
        'updatedAt',
      );
      const user =
        await fixture.database.models.User.findOne().select('+passwordHash');
      expect(user?.passwordHash).to.match(/^\$argon2id\$/);
      await request(app)
        .post('/api/auth/register')
        .set(headers)
        .send({ ...account, email: ' PRIVATE@EXAMPLE.COM ' })
        .expect(409);
      await request(app)
        .get('/api/auth/me')
        .set('Cookie', headers.Cookie)
        .expect(401);
    } catch (error) {
      throw testFailure('Registration failed', error);
    }
  });
  it('rejects invalid data and returns the same error for unknown accounts and wrong passwords', async () => {
    try {
      for (const invalid of [
        { password: 'short' },
        { password: 'x'.repeat(129) },
        { displayName: ' ' },
        { email: { $ne: null } },
        { passwordHash: 'unsafe' },
      ]) {
        await request(app)
          .post('/api/auth/register')
          .set(headers)
          .send({ ...account, ...invalid })
          .expect(400);
      }
      await register();
      for (const input of [
        { ...credentials, email: 'unknown@example.com' },
        { ...credentials, password: 'different-private-password' },
      ]) {
        const result = await request(app)
          .post('/api/auth/login')
          .set(headers)
          .send(input)
          .expect(401);
        expect(result.body.error.code).to.equal('INVALID_CREDENTIALS');
        expect(result.headers['set-cookie'][0]).to.include(headers.Cookie);
      }
      expect(logs)
        .to.include('login_rejected')
        .and.not.include(credentials.email);
    } catch (error) {
      throw testFailure('Credential validation failed', error);
    }
  });
  it('rotates sessions, restores them on a fresh app connection and invalidates logout', async () => {
    try {
      const registered = await register();
      const previous = await login();
      const cookie = await login(previous);
      expect(cookie).not.to.equal(previous);
      await request(app)
        .get('/api/auth/me')
        .set('Cookie', previous)
        .expect(401);
      const db = createDatabase(logger);
      try {
        await db.connect(fixture.uri);
        const restarted = createApp({
          logger,
          routes: await createAuthRouter(db, config),
        });
        await request(restarted)
          .get('/api/auth/me')
          .set('Cookie', cookie)
          .expect('Cache-Control', 'no-store')
          .expect(200, registered.body);
        const result = await request(restarted)
          .post('/api/auth/logout')
          .set(await csrf(cookie, restarted))
          .set('X-Expected-User-Id', registered.body.user.id)
          .expect(204);
        expect(result.headers['set-cookie'][0]).to.include('notes.sid=;');
      } finally {
        await db.disconnect();
      }
      await request(app).get('/api/auth/me').set('Cookie', cookie).expect(401);
      expect(
        await fixture.database.connection
          .collection('sessions')
          .countDocuments(),
      ).to.equal(0);
      for (const event of [
        'registration_success',
        'login_success',
        'logout_success',
      ])
        expect(logs).to.include(event);
      for (const secret of [
        credentials.email,
        credentials.password,
        config.SESSION_SECRET,
        cookie.split('=')[1].split('.')[0].slice(4),
        '$argon2id',
      ])
        expect(logs).not.to.include(secret);
    } catch (error) {
      throw testFailure('Session lifecycle failed', error);
    }
  });
  it('only issues production cookies behind the configured HTTPS proxy', async () => {
    try {
      await register();
      const routes = await createAuthRouter(fixture.database, {
        ...config,
        NODE_ENV: 'production',
      });
      const trusted = createApp({
        logger,
        routes,
        trustedProxyIp: '127.0.0.1',
      });
      const untrusted = createApp({
        logger,
        routes,
        trustedProxyIp: '192.0.2.1',
      });
      await request(untrusted)
        .post('/api/auth/login')
        .set('X-Forwarded-Proto', 'https')
        .send(credentials)
        .expect(403);
      await request(trusted)
        .post('/api/auth/login')
        .send(credentials)
        .expect(403);
      const result = await request(trusted)
        .post('/api/auth/login')
        .set(await csrf('', trusted, true))
        .set('X-Forwarded-Proto', 'https')
        .send(credentials)
        .expect(200);
      const header = String(result.headers['set-cookie'][0]);
      expect(header).to.include('; Secure');
      await request(trusted)
        .get('/api/auth/me')
        .set('X-Forwarded-Proto', 'https')
        .set('Cookie', header.split(';')[0])
        .expect(200, result.body);
    } catch (error) {
      throw testFailure('Proxy handling failed', error);
    }
  });

  it('withholds a CSRF token when the store fails and allows a fresh request', async () => {
    const write = mock.method(
      MongoStore.prototype,
      'set',
      /** @type {typeof MongoStore.prototype.set} */
      (
        (_id, _data, callback) => {
          callback?.(new Error('private-store-error'));
        }
      ),
    );
    try {
      const failed = await request(app).get('/api/auth/csrf').expect(503);
      expect(failed.body.error.code).to.equal('DATABASE_UNAVAILABLE');
      expect(failed.body).not.to.have.property('csrfToken');
      expect(failed.headers).not.to.have.property('set-cookie');
      expect(logs).not.to.include('private-store-error');
    } finally {
      write.mock.restore();
    }
    await csrf();
  });

  it('removes a partially saved session without issuing a cookie or retrying', async () => {
    try {
      await register();
      const original = MongoStore.prototype.set;
      /** @type {typeof original} @this {MongoStore} */
      const failAfterWrite = function (id, data, callback) {
        original.call(this, id, data, (error) =>
          callback?.(error ?? new Error('private-store-error')),
        );
      };
      const write = mock.method(MongoStore.prototype, 'set', failAfterWrite);
      try {
        const response = await request(app)
          .post('/api/auth/login')
          .set(headers)
          .send(credentials)
          .expect(500);
        expect(response.headers).not.to.have.property('set-cookie');
        expect(write.mock.callCount()).to.equal(1);
        expect(
          await fixture.database.connection
            .collection('sessions')
            .countDocuments(),
        ).to.equal(0);
        expect(logs).not.to.include('private-store-error');
      } finally {
        write.mock.restore();
      }
    } catch (error) {
      throw testFailure('Session cleanup failed', error);
    }
  });

  it('serves the same token to parallel callers without rewriting the login session', async () => {
    try {
      const registered = await register();
      const cookie = await login();
      const write = mock.method(MongoStore.prototype, 'set');
      try {
        const [first, second] = await Promise.all([csrf(cookie), csrf(cookie)]);
        expect(first).to.deep.equal(second);
        expect(first['X-CSRF-Token']).not.to.equal(headers['X-CSRF-Token']);
        expect(write.mock.callCount()).to.equal(0);
        await request(app)
          .post('/api/auth/logout')
          .set(first)
          .set('X-Expected-User-Id', registered.body.user.id)
          .expect(204);
      } finally {
        write.mock.restore();
      }
    } catch (error) {
      throw testFailure('Concurrent token requests failed', error);
    }
  });

  it('keeps logout effective when a token request resumes with a stale session', async () => {
    try {
      const registered = await register();
      const cookie = await login();
      const original = MongoStore.prototype.get;
      /** @type {() => void} */
      let resume = () => {};
      const loaded = new Promise((resolve) => {
        /** @type {typeof original} @this {MongoStore} */
        const pause = function (id, callback) {
          original.call(this, id, (error, data) => {
            resume = () => callback(error, data);
            resolve(undefined);
          });
        };
        mock.method(MongoStore.prototype, 'get', pause, { times: 1 });
      });
      const pending = csrf(cookie);
      try {
        await Promise.race([loaded, pending]);
        await request(app)
          .post('/api/auth/logout')
          .set(await csrf(cookie))
          .set('X-Expected-User-Id', registered.body.user.id)
          .expect(204);
      } finally {
        resume();
        await pending;
      }
      await request(app).get('/api/auth/me').set('Cookie', cookie).expect(401);
    } catch (error) {
      throw testFailure('Logout race regression failed', error);
    }
  });

  it('blocks missing, invalid, cross-session and pre-login tokens', async () => {
    try {
      const other = await csrf();
      for (const invalid of [
        { Cookie: headers.Cookie },
        { ...headers, 'X-CSRF-Token': 'invalid' },
        { ...headers, Cookie: other.Cookie },
      ]) {
        const response = await request(app)
          .post('/api/auth/register')
          .set(invalid)
          .send(account)
          .expect(403);
        expect(response.body.error.code).to.equal('INVALID_CSRF');
        expect(response.body.error.requestId).to.equal(
          response.headers['x-request-id'],
        );
      }
      await register();
      const cookie = await login();
      await request(app)
        .post('/api/auth/logout')
        .set({ ...headers, Cookie: cookie })
        .expect(403);
      await request(app).get('/api/auth/me').set('Cookie', cookie).expect(200);
      expect(logs).not.to.include(headers['X-CSRF-Token']);
    } catch (error) {
      throw testFailure('CSRF checks failed', error);
    }
  });

  it('validates protected inputs and takes the owner from the session', async () => {
    try {
      await request(app).get('/api/notes').expect(401);
      await request(app).get('/api/auth/me?userId=other').expect(400);
      await request(app)
        .post('/api/auth/logout')
        .set(headers)
        .send({ userId: 'other' })
        .expect(400);
      const registered = await register();
      const cookie = await login();
      const valid = await csrf(cookie);
      for (const path of [
        '/api/notes/invalid',
        '/api/notes?pageSize=101',
        '/api/notes?ownerId=other',
        '/api/notes?page=1&page=2',
      ]) {
        await request(app).get(path).set('Cookie', cookie).expect(400);
      }
      await request(app)
        .post('/api/notes')
        .set(valid)
        .set('X-Expected-User-Id', registered.body.user.id)
        .send({ ownerId: 'other', title: 'test' })
        .expect(400);
      await request(app)
        .patch('/api/notes/' + registered.body.user.id)
        .set(valid)
        .send({ $set: { title: 'bad' } })
        .expect(400);
      await request(app)
        .get('/api/notes?page=2')
        .set('Cookie', cookie)
        .expect(200, {
          items: [],
          page: 2,
          pageSize: 20,
          hasMore: false,
        });
    } catch (error) {
      throw testFailure('Note policy failed', error);
    }
  });

  it('allows authenticated token recovery and logout after anonymous quota exhaustion', async () => {
    try {
      const registered = await register();
      const cookie = await login();
      // The anonymous setup request already consumed one of 60 slots.
      for (let i = 1; i < 60; i++)
        await request(app)
          .get('/api/auth/csrf')
          .set('Cookie', headers.Cookie)
          .expect(200);
      await request(app)
        .get('/api/auth/csrf')
        .expect('Retry-After', /^\d+$/)
        .expect(429);
      await request(app)
        .post('/api/auth/logout')
        .set('Cookie', cookie)
        .expect(403);
      await request(app)
        .post('/api/auth/logout')
        .set(await csrf(cookie))
        .set('X-Expected-User-Id', registered.body.user.id)
        .expect(204);
      await request(app).get('/api/auth/me').set('Cookie', cookie).expect(401);
    } catch (error) {
      throw testFailure('Token recovery failed', error);
    }
  });

  it('keeps logout available after the session token quota runs out', async () => {
    try {
      await request(app).get('/api/auth/logout/csrf').expect(401);
      const registered = await register();
      const cookie = await login();
      for (let i = 0; i < 60; i++) await csrf(cookie);
      await request(app)
        .get('/api/auth/csrf')
        .set('Cookie', cookie)
        .expect(429);
      /** @type {import('./types.js').TestResponse<{csrfToken:string}>} */
      const result = await request(app)
        .get('/api/auth/logout/csrf')
        .set('Cookie', cookie)
        .expect('Cache-Control', 'no-store')
        .expect(200);
      const authHeaders = {
        Cookie: cookie,
        'X-CSRF-Token': result.body.csrfToken,
        'X-Expected-User-Id': registered.body.user.id,
      };
      await request(app)
        .post('/api/notes')
        .set(authHeaders)
        .send({ title: 'Forbidden' })
        .expect(403);
      await request(app)
        .post('/api/auth/logout')
        .set(authHeaders)
        .set('X-Expected-User-Id', '000000000000000000000000')
        .expect(409);
      await request(app).post('/api/auth/logout').set(authHeaders).expect(204);
      await request(app).get('/api/auth/me').set('Cookie', cookie).expect(401);
    } catch (error) {
      throw testFailure('Logout token isolation failed', error);
    }
  });

  it('limits login and registration together and reports retry time', async () => {
    try {
      const limited = createApp({
        logger,
        routes: await createAuthRouter(fixture.database, config),
      });
      for (let i = 0; i < 20; i++)
        await request(limited)
          .post('/api/auth/login')
          .set(headers)
          .send({})
          .expect(400);
      const result = await request(limited)
        .post('/api/auth/register')
        .set(headers)
        .send(account)
        .expect('Retry-After', /^\d+$/)
        .expect(429);
      expect(result.body.error.code).to.equal('RATE_LIMITED');
      await request(limited).get('/api/health').expect(200);
    } catch (error) {
      throw testFailure('Rate limiting failed', error);
    }
  });

  it('denies expired sessions before TTL cleanup and denies removed accounts', async () => {
    try {
      await register();
      const cookie = await login();
      await fixture.database.connection
        .collection('sessions')
        .updateMany({}, { $set: { expires: new Date(0) } });
      await request(app).get('/api/auth/me').set('Cookie', cookie).expect(401);
      headers = await csrf();
      const fresh = await login();
      await fixture.database.models.User.deleteMany({});
      await request(app).get('/api/auth/me').set('Cookie', fresh).expect(401);
    } catch (error) {
      throw testFailure('Session expiry failed', error);
    }
  });
});
