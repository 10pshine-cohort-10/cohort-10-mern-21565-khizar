import { randomBytes } from 'node:crypto';
import { Writable } from 'node:stream';
import { expect } from 'chai';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { createDatabase } from '../src/config/database.js';
import { createLogger } from '../src/config/logger.js';
import { createAuthRouter } from '../src/routes/auth.js';
import { createNoteService } from '../src/services/notes.js';
import { setupDatabase } from './helpers/database.js';

describe('Note service', () => {
  it('limits previews by Unicode code point and removes private fields', async () => {
    try {
      const text = '😀'.repeat(160);
      const note = {
        id: '1',
        ownerId: '2',
        revision: 'a'.repeat(64),
        title: 'Title',
        contentHtml: '<p>' + text + 'extra</p>',
        createdAt: new Date(),
        updatedAt: new Date(),
      };
      const unused = () => {
        throw new Error('Unexpected repository call');
      };
      const service = createNoteService({
        create: unused,
        update: unused,
        get: unused,
        delete: unused,
        list: () =>
          Promise.resolve({
            items: [note],
            page: 1,
            pageSize: 20,
            hasMore: false,
          }),
      });
      const result = await service.list(note.ownerId, {});
      expect(result.items[0]).to.deep.equal({
        id: note.id,
        title: note.title,
        preview: text,
        createdAt: note.createdAt,
        updatedAt: note.updatedAt,
      });
    } catch (error) {
      throw new Error('Preview check failed', { cause: error });
    }
  });
});

describe('Private notes API', function () {
  this.timeout(120000);
  /** @type {Awaited<ReturnType<typeof setupDatabase>>} */
  let fixture;
  /** @type {import('express').Express} */
  let app;
  /** @typedef {{ Cookie: string, 'X-CSRF-Token': string, 'X-Expected-User-Id': string }} Headers */
  /** @type {Headers} */
  let alice;
  /** @type {Headers} */
  let bob;
  const config = /** @type {const} */ ({
    NODE_ENV: 'test',
    SESSION_SECRET: randomBytes(32).toString('hex'),
  });
  let logs = '';
  const logger = createLogger({
    destination: new Writable({
      write(chunk, _encoding, done) {
        logs += chunk.toString();
        done();
      },
    }),
  });

  /** @param {string} name @returns {Promise<Headers>} */
  async function signIn(name) {
    try {
      const token = await request(app).get('/api/auth/csrf').expect(200);
      const headers = {
        Cookie: String(token.headers['set-cookie'][0]).split(';')[0],
        'X-CSRF-Token': token.body.csrfToken,
      };
      const credentials = {
        email: name + '@example.com',
        password: 'test-only-password',
      };
      await request(app)
        .post('/api/auth/register')
        .set(headers)
        .send({ ...credentials, displayName: name })
        .expect(201);
      const login = await request(app)
        .post('/api/auth/login')
        .set(headers)
        .send(credentials)
        .expect(200);
      const Cookie = String(login.headers['set-cookie'][0]).split(';')[0];
      const fresh = await request(app)
        .get('/api/auth/csrf')
        .set('Cookie', Cookie)
        .expect(200);
      return {
        Cookie,
        'X-CSRF-Token': fresh.body.csrfToken,
        'X-Expected-User-Id': login.body.user.id,
      };
    } catch (error) {
      throw new Error('Test sign-in failed', { cause: error });
    }
  }

  before(async () => {
    try {
      fixture = await setupDatabase();
      const routes = await createAuthRouter(fixture.database, config);
      app = createApp({ logger, routes });
      alice = await signIn('alice');
      bob = await signIn('bob');
    } catch (error) {
      throw new Error('Note API setup failed', { cause: error });
    }
  });
  beforeEach(() => fixture.database.models.Note.deleteMany({}).exec());
  after(() => fixture?.cleanup());

  const base = '/api/notes';
  it('persists a private note across API instances and revokes the session on logout', async () => {
    const second = createDatabase(logger);
    try {
      const owner = await signIn('journey');
      const created = await request(app)
        .post(base)
        .set(owner)
        .send({
          title: 'Journal',
          contentHtml:
            '<p onclick="bad()">My <strong>entry</strong></p><script>bad()</script>',
        })
        .expect(201);
      const path = base + '/' + created.body.note.id;
      const clean = '<p>My <strong>entry</strong></p>';
      expect(created.body.note.contentHtml).to.equal(clean);

      await second.connect(fixture.uri);
      const other = createApp({
        logger,
        routes: await createAuthRouter(second, config),
      });
      await request(other).get(path).set(owner).expect(200, created.body);
      const list = await request(other).get(base).set(owner).expect(200);
      expect(list.body.items).to.have.length(1);
      expect(list.body.items[0].preview).to.equal('My entry');
      const privateList = await request(other).get(base).set(bob).expect(200);
      expect(privateList.body.items).to.deep.equal([]);
      await request(other)
        .patch(path)
        .set(bob)
        .send({ title: 'Wrong owner' })
        .expect(404);
      await request(other)
        .delete(path)
        .set(bob)
        .set('X-Expected-Revision', created.body.note.revision)
        .expect(404);

      const updated = await request(other)
        .patch(path)
        .set(owner)
        .send({
          title: 'Edited',
          contentHtml: '<img src=x><em onclick="bad()">Saved</em>',
        })
        .expect(200);
      const stored = await fixture.database.models.Note.findById(
        created.body.note.id,
      ).exec();
      expect(stored?.contentHtml).to.equal('<em>Saved</em>');
      await request(app)
        .delete(path)
        .set(owner)
        .set('X-Expected-Revision', created.body.note.revision)
        .expect(409);
      await request(app).get(path).set(owner).expect(200, updated.body);
      await request(app)
        .delete(path)
        .set(owner)
        .set('X-Expected-Revision', updated.body.note.revision)
        .expect(204);
      await request(other).get(path).set(owner).expect(404);

      const token = await request(other)
        .get('/api/auth/logout/csrf')
        .set(owner)
        .expect(200);
      await request(other)
        .post('/api/auth/logout')
        .set(owner)
        .set('X-CSRF-Token', token.body.csrfToken)
        .expect(204);
      await request(app).get(base).set(owner).expect(401);
      await request(app).get('/api/auth/me').set(owner).expect(401);
      await request(app).get('/api/auth/me').set(bob).expect(200);
    } catch (error) {
      throw new Error('Cross-instance notes journey failed', { cause: error });
    } finally {
      await second.disconnect();
    }
  });

  it('does not revoke the current session for a missing or stale logout identity', async () => {
    try {
      const current = {
        Cookie: bob.Cookie,
        'X-CSRF-Token': bob['X-CSRF-Token'],
      };
      await request(app).post('/api/auth/logout').set(current).expect(400);
      const result = await request(app)
        .post('/api/auth/logout')
        .set({ ...alice, ...current })
        .expect(409);
      expect(result.body.error.code).to.equal('ACCOUNT_CHANGED');
      const me = await request(app)
        .get('/api/auth/me')
        .set(current)
        .expect(200);
      expect(me.body.user.id).to.equal(bob['X-Expected-User-Id']);
    } catch (error) {
      throw new Error('Logout account check failed', { cause: error });
    }
  });

  it('keeps the draft tied to its original account across a token refresh', async () => {
    try {
      const draft = { title: 'Private draft' };
      await request(app)
        .post(base)
        .set({ ...alice, Cookie: bob.Cookie })
        .send(draft)
        .expect(403);
      const fresh = await request(app)
        .get('/api/auth/csrf')
        .set('Cookie', bob.Cookie)
        .expect(200);
      const current = {
        Cookie: bob.Cookie,
        'X-CSRF-Token': fresh.body.csrfToken,
      };
      await request(app).post(base).set(current).send(draft).expect(400);
      const refused = await request(app)
        .post(base)
        .set({ ...alice, ...current })
        .send(draft)
        .expect(409);
      expect(refused.body.error.code).to.equal('ACCOUNT_CHANGED');
      expect(await fixture.database.models.Note.countDocuments()).to.equal(0);
      await request(app).post(base).set(alice).send(draft).expect(201);
    } catch (error) {
      throw new Error('Draft account check failed', { cause: error });
    }
  });

  it('sanitizes stored HTML, preserves formatting and keeps note text out of logs', async () => {
    try {
      const title = 'Private meeting';
      const clean = '<p>Secret &amp; <strong>bold</strong></p><p>link</p>';
      const dirty =
        '<p onclick="bad()">Secret &amp; <strong style="color:red">bold</strong></p>' +
        '<script>bad()</script><style>bad</style><img src=x onerror=bad()><iframe>bad</iframe>' +
        '<p><a href="javascript:bad()">link</a></p>';
      const created = await request(app)
        .post(base)
        .set(alice)
        .send({ title: ' ' + title + ' ', contentHtml: dirty })
        .expect(201);
      const note = created.body.note;
      const url = base + '/' + note.id;
      expect(created.headers.location).to.equal(url);
      expect(note).to.have.all.keys(
        'id',
        'title',
        'contentHtml',
        'createdAt',
        'updatedAt',
        'revision',
      );
      expect(note.title).to.equal(title);
      expect(note.contentHtml).to.equal(clean);
      const saved = await fixture.database.models.Note.findById(note.id).exec();
      expect(saved?.contentHtml).to.equal(clean);
      await request(app)
        .get(url)
        .set(alice)
        .expect('Cache-Control', 'no-store')
        .expect(200, { note });
      const list = await request(app).get(base).set(alice).expect(200);
      expect(list.body.items[0].preview).to.equal('Secret & bold link');
      expect(list.body.items[0]).not.to.have.property('contentHtml');
      const changed = await request(app)
        .patch(url)
        .set(alice)
        .send({
          contentHtml:
            '<svg><script>bad()</script></svg><em id="bad">Updated</em>',
        })
        .expect(200);
      expect(changed.body.note.contentHtml).to.equal('<em>Updated</em>');
      expect(changed.body.note.title).to.equal(title);
      const renamed = await request(app)
        .patch(url)
        .set(alice)
        .send({ title: 'New title' })
        .expect(200);
      expect(renamed.body.note.contentHtml).to.equal('<em>Updated</em>');
      await request(app).get(url).set(alice).expect(200, renamed.body);
      expect(note.revision).to.match(/^[a-f0-9]{64}$/);
      expect(changed.body.note.revision).not.to.equal(note.revision);
      expect(renamed.body.note.revision).not.to.equal(
        changed.body.note.revision,
      );
      await request(app).delete(url).set(alice).expect(400);
      await request(app)
        .delete(url)
        .set(alice)
        .set('X-Expected-Revision', '2.0')
        .expect(400);
      const stale = await request(app)
        .delete(url)
        .set(alice)
        .set('X-Expected-Revision', String(note.revision))
        .expect(409);
      expect(stale.body.error.code).to.equal('NOTE_CHANGED');
      const fresh = await request(app)
        .get(url)
        .set(alice)
        .expect(200, renamed.body);
      await request(app)
        .delete(url)
        .set(alice)
        .set('X-Expected-Revision', String(fresh.body.note.revision))
        .expect(204);
      await request(app).get(url).set(alice).expect(404);
      expect(logs).to.include('note_created').and.include('note_deleted');
      expect(logs).not.to.include(title);
      expect(logs).not.to.include('Secret');
      expect(logs).not.to.include('Updated');
    } catch (error) {
      throw new Error('Note lifecycle failed', { cause: error });
    }
  });

  it('rejects a stale dashboard identity without returning another account’s notes', async () => {
    try {
      await request(app)
        .post(base)
        .set(bob)
        .send({ title: 'Bob private' })
        .expect(201);
      const stale = await request(app)
        .get(base)
        .set({ ...alice, Cookie: bob.Cookie })
        .expect(409);
      expect(stale.body.error.code).to.equal('ACCOUNT_CHANGED');
      expect(stale.text).not.to.include('Bob private');
      await request(app).get(base).set(bob).expect(200);
    } catch (error) {
      throw new Error('Dashboard identity check failed', { cause: error });
    }
  });

  it('rejects stale editor identities before reading, changing or removing a note', async () => {
    try {
      const created = await request(app)
        .post(base)
        .set(bob)
        .send({ title: 'Private' })
        .expect(201);
      const url = base + '/' + created.body.note.id;
      const stale = {
        ...bob,
        'X-Expected-User-Id': alice['X-Expected-User-Id'],
      };
      for (const call of [
        request(app).get(url),
        request(app).patch(url).send({ title: 'Changed' }),
        request(app).delete(url),
      ]) {
        /** @type {import('./types.js').TestResponse<import('../src/types.js').ErrorResponse>} */
        const rejected = await call.set(stale).expect(409);
        expect(rejected.body.error.code).to.equal('ACCOUNT_CHANGED');
      }
      await request(app).get(url).set(bob).expect(200, created.body);
    } catch (error) {
      throw new Error('Stale editor account check failed', { cause: error });
    }
  });

  it('isolates owners, paginates and hides inaccessible records behind the same 404', async () => {
    try {
      for (const title of ['First', 'Second']) {
        await request(app).post(base).set(alice).send({ title }).expect(201);
      }
      const result = await request(app)
        .post(base)
        .set(bob)
        .send({ title: 'Private' })
        .expect(201);
      const url = base + '/' + result.body.note.id;
      expect(result.body.note.contentHtml).to.equal('');
      for (const page of [1, 2]) {
        const response = await request(app)
          .get(base)
          .query({ page, pageSize: 1 })
          .set(alice)
          .expect(200);
        expect(
          response.body.items.map(
            (/** @type {{title:string}} */ item) => item.title,
          ),
        ).to.deep.equal([page === 1 ? 'Second' : 'First']);
        expect(response.body.hasMore).to.equal(page === 1);
        expect(response.body.page).to.equal(page);
      }
      for (const path of [url, base + '/000000000000000000000000']) {
        for (const call of [
          request(app).get(path),
          request(app).patch(path).send({ title: 'Changed' }),
          request(app)
            .delete(path)
            .set('X-Expected-Revision', result.body.note.revision),
        ]) {
          const response = await call.set(alice).expect(404);
          expect(response.body.error.code).to.equal('NOT_FOUND');
        }
      }
      await request(app).get(url).set(bob).expect(200, result.body);
    } catch (error) {
      throw new Error('Owner isolation failed', { cause: error });
    }
  });

  it('rejects invalid writes without changing the stored note and supports clearing the body', async () => {
    try {
      await request(app)
        .post(base)
        .set('Cookie', alice.Cookie)
        .send({ title: 'Test' })
        .expect(403);
      await request(app).get(base).expect(401);
      const contentHtml = 'a'.repeat(50000);
      const created = await request(app)
        .post(base)
        .set(alice)
        .send({ title: 'a'.repeat(200), contentHtml })
        .expect(201);
      const url = base + '/' + created.body.note.id;
      for (const input of [
        { title: ' ' },
        { title: 'a'.repeat(201) },
        { contentHtml: contentHtml + 'x' },
        { contentHtml: null },
        { ownerId: 'other' },
      ]) {
        await request(app)
          .post(base)
          .set(alice)
          .send({ title: 'Test', ...input })
          .expect(400);
        await request(app).patch(url).set(alice).send(input).expect(400);
      }
      await request(app).patch(url).set(alice).send({}).expect(400);
      await request(app)
        .patch(base + '/wrong')
        .set(alice)
        .send({ title: 'Test' })
        .expect(400);
      await request(app)
        .delete(url)
        .set(alice)
        .send({ ownerId: 'other' })
        .expect(400);
      await request(app).get(url).set(alice).expect(200, created.body);
      const cleared = await request(app)
        .patch(url)
        .set(alice)
        .send({ contentHtml: '' })
        .expect(200);
      expect(cleared.body.note.contentHtml).to.equal('');
    } catch (error) {
      throw new Error('Note validation failed', { cause: error });
    }
  });
});
