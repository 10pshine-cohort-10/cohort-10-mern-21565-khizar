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
    let called = false;
    const service = await createAuthService({
      async create() {
        called = true;
        throw new Error('Unexpected write');
      },
      async findById() {
        return null;
      },
      async findByEmail() {
        return null;
      },
      async findCredentialsByEmail() {
        return null;
      },
    });
    await rejects(service.register({ ...account, role: 'admin' }), {
      name: 'ZodError',
    });
    expect(called).to.equal(false);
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
    fixture = await setupDatabase();
    app = createApp({
      logger,
      routes: await createAuthRouter(fixture.database, config),
    });
  });
  after(async () => {
    await fixture?.cleanup();
  });
  beforeEach(async () => {
    await fixture.database.connection.collection('sessions').deleteMany({});
    await fixture.database.models.User.deleteMany({});
    logs = '';
  });

  async function register() {
    return request(app).post('/api/auth/register').send(account).expect(201);
  }
  async function login(cookie = '') {
    const result = await request(app)
      .post('/api/auth/login')
      .set('Cookie', cookie)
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
  }
  it('registers without signing in and stores only a hash', async () => {
    const result = await register();
    expect(result.headers).not.to.have.property('set-cookie');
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
      .send({ ...account, email: ' PRIVATE@EXAMPLE.COM ' })
      .expect(409);
    await request(app).get('/api/auth/me').expect(401);
  });
  it('rejects invalid data and returns the same error for unknown accounts and wrong passwords', async () => {
    for (const invalid of [
      { password: 'short' },
      { password: 'x'.repeat(129) },
      { displayName: ' ' },
      { email: { $ne: null } },
      { passwordHash: 'unsafe' },
    ]) {
      await request(app)
        .post('/api/auth/register')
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
        .send(input)
        .expect(401);
      expect(result.body.error.code).to.equal('INVALID_CREDENTIALS');
      expect(result.headers).not.to.have.property('set-cookie');
    }
    expect(logs)
      .to.include('login_rejected')
      .and.not.include(credentials.email);
  });
  it('rotates sessions, restores them on a fresh app connection and invalidates logout', async () => {
    const registered = await register();
    const previous = await login();
    const cookie = await login(previous);
    expect(cookie).not.to.equal(previous);
    await request(app).get('/api/auth/me').set('Cookie', previous).expect(401);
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
        .set('Cookie', cookie)
        .expect(204);
      expect(result.headers['set-cookie'][0]).to.include('notes.sid=;');
    } finally {
      await db.disconnect();
    }
    await request(app).get('/api/auth/me').set('Cookie', cookie).expect(401);
    expect(
      await fixture.database.connection.collection('sessions').countDocuments(),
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
  });
  it('denies expired sessions before TTL cleanup and denies removed accounts', async () => {
    await register();
    const cookie = await login();
    await fixture.database.connection
      .collection('sessions')
      .updateMany({}, { $set: { expires: new Date(0) } });
    await request(app).get('/api/auth/me').set('Cookie', cookie).expect(401);
    const fresh = await login();
    await fixture.database.models.User.deleteMany({});
    await request(app).get('/api/auth/me').set('Cookie', fresh).expect(401);
  });
});
