import { mock } from 'node:test';
import { createServer } from 'node:net';
import { once } from 'node:events';
import { runServer } from './helpers/server-process.js';
import { expect } from 'chai';
import mongoose from 'mongoose';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { createLogger } from '../src/config/logger.js';
import { createDatabase } from '../src/config/database.js';
import { createUserRepository } from '../src/repositories/users.js';
import { createNoteRepository } from '../src/repositories/notes.js';
import { databaseError } from '../src/errors/database-error.js';
import { AppError } from '../src/errors/app-error.js';
import { setupDatabase, validateTestUri } from './helpers/database.js';

/** @param {Promise<unknown>} operation @param {import('../src/errors/app-error.js').ErrorCode} code */
async function rejectsWith(operation, code) {
  try {
    await operation;
  } catch (error) {
    expect(error).to.be.instanceOf(AppError);
    if (!(error instanceof AppError)) throw error;
    expect(error.code).to.equal(code);
    expect(error.message).not.to.include('private-');
    return;
  }
  throw new Error(`Expected ${code}`);
}

/** @param {string} email */
const account = (email) => ({
  displayName: 'My account',
  email,
  passwordHash: 'private-stored-hash',
});

/** @type {Awaited<ReturnType<typeof setupDatabase>>} */
let fixture;
/** @type {ReturnType<typeof createUserRepository>} */
let users;
/** @type {ReturnType<typeof createNoteRepository>} */
let notes;
/** @type {string} */
let alice;
/** @type {string} */
let bob;

describe('MongoDB persistence and repositories', function () {
  this.timeout(120000);

  before(async () => {
    fixture = await setupDatabase();
    users = createUserRepository(fixture.database.models.User);
    notes = createNoteRepository(fixture.database.models.Note);
  });
  beforeEach(async () => {
    await fixture.database.models.Note.deleteMany({});
    await fixture.database.models.User.deleteMany({});
    alice = (await users.create(account('alice@example.com'))).id;
    bob = (await users.create(account('bob@example.com'))).id;
  });
  after(async () => {
    await fixture?.cleanup();
  });

  it('normalizes users, stores timestamps, and keeps hashes out of ordinary results', async () => {
    const created = await users.create(account('  My.Email@Example.com '));
    expect(created.email).to.equal('my.email@example.com');
    expect(created.createdAt).to.be.instanceOf(Date);
    expect(created.updatedAt).to.be.instanceOf(Date);
    expect(created).not.to.have.property('passwordHash');
    expect(await users.findById(created.id)).to.deep.equal(created);
    expect(await users.findByEmail(' MY.EMAIL@example.com ')).to.deep.equal(
      created,
    );
    expect(
      await fixture.database.models.User.findById(created.id).lean(),
    ).not.to.have.property('passwordHash');
    expect(
      (await users.findCredentialsByEmail(created.email))?.passwordHash,
    ).to.equal('private-stored-hash');
    expect(await users.findByEmail('missing@example.com')).to.equal(null);
  });

  it('enforces the unique email index even for concurrent creation', async () => {
    const results = await Promise.allSettled([
      users.create(account('same@example.com')),
      users.create(account(' SAME@example.com ')),
    ]);
    expect(
      results.filter((result) => result.status === 'fulfilled'),
    ).to.have.length(1);
    const rejected = results.find((result) => result.status === 'rejected');
    expect(rejected?.status === 'rejected' && rejected.reason.code).to.equal(
      'CONFLICT',
    );
  });

  it('validates user fields and rejects query operators', async () => {
    await rejectsWith(
      users.create({ ...account('bad'), displayName: '' }),
      'VALIDATION_ERROR',
    );
    // @ts-expect-error Deliberately untrusted input at the repository boundary.
    await rejectsWith(users.findByEmail({ $ne: null }), 'VALIDATION_ERROR');
    await rejectsWith(users.findById('invalid'), 'VALIDATION_ERROR');
  });

  it('allows deletion of an unchanged note stored before revision tracking', async () => {
    try {
      const note = await notes.create(alice, { title: 'Legacy' });
      await fixture.database.models.Note.collection.updateOne(
        { title: 'Legacy' },
        { $unset: { revision: 1 } },
      );
      const snapshot = await notes.get(alice, note.id);
      expect(snapshot.revision).to.equal(note.revision);
      await notes.delete(alice, note.id, snapshot.revision);
      await rejectsWith(notes.get(alice, note.id), 'NOT_FOUND');
    } catch (error) {
      throw new Error('Legacy deletion failed', { cause: error });
    }
  });

  it('rejects deletion after a legacy write even with the same timestamp and counter', async () => {
    try {
      const original = await notes.create(alice, { title: 'Original' });
      const id = new mongoose.Types.ObjectId(original.id);
      const collection = fixture.database.models.Note.collection;
      for (const change of [
        { contentHtml: '<p>New body</p>' },
        { title: 'New title' },
      ]) {
        const snapshot = await notes.get(alice, original.id);
        await collection.updateOne({ _id: id }, { $set: change });
        await rejectsWith(
          notes.delete(alice, original.id, snapshot.revision),
          'NOTE_CHANGED',
        );
        const latest = await notes.get(alice, original.id);
        expect(latest).to.include(change);
        expect(latest.updatedAt).to.deep.equal(original.updatedAt);
        expect(latest.revision).not.to.equal(snapshot.revision);
      }
      const fresh = await notes.get(alice, original.id);
      await notes.delete(alice, original.id, fresh.revision);
    } catch (error) {
      throw new Error('Legacy writer protection failed', { cause: error });
    }
  });

  it('preserves a write that arrives between revision validation and the atomic delete', async () => {
    const note = await notes.create(alice, { title: 'Original' });
    const collection = fixture.database.models.Note.collection;
    const remove = collection.deleteOne.bind(collection);
    // Interleave a real legacy update at the driver boundary without a timing dependency.
    /** @type {typeof remove} */
    const saveFirst = async (filter, options) => {
      try {
        await collection.updateOne(
          { _id: new mongoose.Types.ObjectId(note.id) },
          { $set: { contentHtml: 'Saved during deletion' } },
        );
        return await remove(filter, options);
      } catch (error) {
        throw new Error('Interleaved write failed', { cause: error });
      }
    };
    const deletion = mock.method(collection, 'deleteOne', saveFirst);
    try {
      await rejectsWith(
        notes.delete(alice, note.id, note.revision),
        'NOTE_CHANGED',
      );
      expect((await notes.get(alice, note.id)).contentHtml).to.equal(
        'Saved during deletion',
      );
    } finally {
      deletion.mock.restore();
    }
  });

  it('persists note CRUD and user data across independent connections', async () => {
    const note = await notes.create(alice, {
      title: ' My title ',
      contentHtml: '<p>private-note</p>',
    });
    expect(note.title).to.equal('My title');
    const other = createDatabase(createLogger({ level: 'silent' }));
    try {
      await other.connect(fixture.uri);
      const otherNotes = createNoteRepository(other.models.Note);
      expect(await otherNotes.get(alice, note.id)).to.deep.equal(note);
      expect(
        (await createUserRepository(other.models.User).findById(alice))?.email,
      ).to.equal('alice@example.com');
      const updated = await otherNotes.update(alice, note.id, {
        title: 'Updated',
        contentHtml: '',
      });
      expect(updated.contentHtml).to.equal('');
      expect(updated.createdAt).to.deep.equal(note.createdAt);
      expect(updated.updatedAt.getTime()).to.be.at.least(
        note.updatedAt.getTime(),
      );
      expect((await notes.get(alice, note.id)).title).to.equal('Updated');
      await rejectsWith(
        notes.delete(alice, note.id, note.revision),
        'NOTE_CHANGED',
      );
      await notes.delete(alice, note.id, updated.revision);
      await rejectsWith(otherNotes.get(alice, note.id), 'NOT_FOUND');
    } finally {
      await other.disconnect();
    }
  });

  it('isolates every operation between two owners', async () => {
    const note = await notes.create(alice, { title: 'Private' });
    await notes.create(bob, { title: 'Bob only' });
    expect(
      (await notes.list(alice)).items.map((item) => item.title),
    ).to.deep.equal(['Private']);
    expect(
      (await notes.list(bob)).items.map((item) => item.title),
    ).to.deep.equal(['Bob only']);
    await rejectsWith(notes.get(bob, note.id), 'NOT_FOUND');
    await rejectsWith(
      notes.update(bob, note.id, { title: 'Stolen' }),
      'NOT_FOUND',
    );
    await rejectsWith(notes.delete(bob, note.id, note.revision), 'NOT_FOUND');
    expect((await notes.get(alice, note.id)).title).to.equal('Private');
    const missing = new mongoose.Types.ObjectId().toString();
    await rejectsWith(notes.get(alice, missing), 'NOT_FOUND');
    await rejectsWith(
      notes.update(alice, missing, { title: 'Missing' }),
      'NOT_FOUND',
    );
    await rejectsWith(notes.delete(alice, missing, note.revision), 'NOT_FOUND');
  });

  it('rejects missing/malformed owners on every public operation', async () => {
    const id = new mongoose.Types.ObjectId().toString();
    for (const owner of ['', 'invalid', undefined, { $ne: null }]) {
      await rejectsWith(
        // @ts-expect-error Check omitted and malicious owner values at runtime.
        notes.create(owner, { title: 'Invalid' }),
        'VALIDATION_ERROR',
      );
      // @ts-expect-error Check omitted and malicious owner values at runtime.
      await rejectsWith(notes.list(owner), 'VALIDATION_ERROR');
      // @ts-expect-error Check omitted and malicious owner values at runtime.
      await rejectsWith(notes.get(owner, id), 'VALIDATION_ERROR');
      await rejectsWith(
        // @ts-expect-error Check omitted and malicious owner values at runtime.
        notes.update(owner, id, { title: 'Invalid' }),
        'VALIDATION_ERROR',
      );
      await rejectsWith(
        // @ts-expect-error Check omitted and malicious owner values at runtime.
        notes.delete(owner, id, '0'.repeat(64)),
        'VALIDATION_ERROR',
      );
    }
  });

  it('rejects ownership reassignment, operators, empty updates and oversized fields', async () => {
    const note = await notes.create(alice, { title: 'Private' });
    await rejectsWith(
      // @ts-expect-error Protected fields are not accepted.
      notes.create(alice, { title: 'Invalid', ownerId: bob }),
      'VALIDATION_ERROR',
    );
    await rejectsWith(
      // @ts-expect-error Protected fields are not accepted.
      notes.update(alice, note.id, { ownerId: bob }),
      'VALIDATION_ERROR',
    );
    await rejectsWith(
      // @ts-expect-error Operators are not accepted.
      notes.update(alice, note.id, { $set: { title: 'Invalid' } }),
      'VALIDATION_ERROR',
    );
    await rejectsWith(notes.update(alice, note.id, {}), 'VALIDATION_ERROR');
    await rejectsWith(
      notes.update(alice, note.id, { title: ' ' }),
      'VALIDATION_ERROR',
    );
    await rejectsWith(
      notes.create(alice, { title: 'x'.repeat(201) }),
      'VALIDATION_ERROR',
    );
    await rejectsWith(
      notes.update(alice, note.id, { contentHtml: 'x'.repeat(50001) }),
      'VALIDATION_ERROR',
    );
    await rejectsWith(notes.get(alice, 'invalid'), 'VALIDATION_ERROR');
    expect((await notes.get(alice, note.id)).ownerId).to.equal(alice);
  });

  it('paginates deterministically when update timestamps tie', async () => {
    for (let i = 0; i < 5; i++)
      await notes.create(alice, { title: `Note ${i}` });
    await fixture.database.models.Note.updateMany(
      { ownerId: alice },
      { $set: { updatedAt: new Date('2026-01-01') } },
      { timestamps: false },
    );
    const all = await notes.list(alice);
    const first = await notes.list(alice, { pageSize: 2 });
    const second = await notes.list(alice, { page: 2, pageSize: 2 });
    const third = await notes.list(alice, { page: 3, pageSize: 2 });
    expect([...first.items, ...second.items, ...third.items]).to.deep.equal(
      all.items,
    );
    expect(all.items.map((item) => item.id)).to.deep.equal(
      all.items
        .map((item) => item.id)
        .sort()
        .reverse(),
    );
    expect(first.hasMore).to.equal(true);
    expect(third.hasMore).to.equal(false);
    expect((await notes.list(bob)).items).to.deep.equal([]);
    for (const options of [{ page: 0 }, { pageSize: 101 }, { page: 1.5 }]) {
      await rejectsWith(notes.list(alice, options), 'VALIDATION_ERROR');
    }
  });

  it('defines the required indexes and translates actual schema failures safely', async () => {
    const indexes = await fixture.database.models.Note.listIndexes();
    expect(
      indexes.find((index) => index.name === 'owner_recent_notes')?.key,
    ).to.deep.equal({ ownerId: 1, updatedAt: -1, _id: -1 });
    try {
      await fixture.database.models.Note.create({ ownerId: alice, title: '' });
      throw new Error('Expected validation to fail');
    } catch (error) {
      expect(databaseError(error).code).to.equal('VALIDATION_ERROR');
    }
    expect(
      databaseError(new Error('private-db-secret')).message,
    ).not.to.include('private-db-secret');
  });

  it('connects before HTTP startup and disconnects on SIGTERM', async () => {
    const reservation = createServer().listen(0, '127.0.0.1');
    await once(reservation, 'listening');
    const address = reservation.address();
    if (!address || typeof address === 'string')
      throw new Error('Expected a TCP port');
    await new Promise((resolve) => reservation.close(resolve));
    const result = await runServer(fixture.uri, address.port, true);
    expect(result.code).to.equal(0);
    expect(result.errors).to.equal('');
    expect(result.output).not.to.include(fixture.uri);
    const events = result.output
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line).event);
    expect(events).to.include('server_started');
    expect(events.indexOf('database_connected')).to.be.lessThan(
      events.indexOf('server_started'),
    );
    expect(events.indexOf('shutdown_started')).to.be.lessThan(
      events.indexOf('database_disconnected'),
    );
  });

  it('preserves successful signal shutdown while index creation is pending', async () => {
    const result = await runServer(fixture.uri, 3000, false, true);
    expect(result.code).to.equal(0);
    expect(result.errors).to.equal('');
    expect(result.output).to.include('shutdown_started');
    expect(result.output).to.include('database_disconnected');
    expect(result.output).not.to.include('server_started');
  });

  it('disconnects MongoDB when the HTTP port is occupied', async () => {
    const blocker = createServer().listen(0, '127.0.0.1');
    await once(blocker, 'listening');
    try {
      const address = blocker.address();
      if (!address || typeof address === 'string')
        throw new Error('Expected a TCP port');
      const result = await runServer(fixture.uri, address.port);
      expect(result.code).to.equal(1);
      expect(result.errors).to.equal('');
      expect(result.output).to.include('startup_failed');
      expect(result.output).to.include('database_disconnected');
    } finally {
      await new Promise((resolve) => blocker.close(resolve));
    }
  });

  it('exits without listening or leaking credentials when MongoDB cannot connect', async () => {
    const result = await runServer(
      'mongodb://private-user:private-password@127.0.0.1:1/notes_test',
      3000,
    );
    expect(result.code).to.equal(1);
    expect(result.output).to.include('database_startup_failed');
    expect(result.output).not.to.include('server_started');
    expect(result.output).not.to.include('private-');
    expect(result.errors).to.equal('');
  });

  it('reports readiness only for a live database and keeps health independent', async () => {
    const other = createDatabase(createLogger({ level: 'silent' }));
    const app = createApp({
      logger: createLogger({ level: 'silent' }),
      isReady: other.isReady,
    });
    await request(app)
      .get('/api/ready')
      .expect(503)
      .expect('Cache-Control', 'no-store');
    try {
      await other.connect(fixture.uri);
      await request(app).get('/api/ready').expect(200, { status: 'ready' });
    } finally {
      await other.disconnect();
    }
    await request(app).get('/api/ready').expect(503);
    await request(app).get('/api/health').expect(200, { status: 'ok' });
  });
});

describe('Database test target safeguards', () => {
  it('allows only an explicitly named loopback test target', () => {
    expect(
      validateTestUri('mongodb://127.0.0.1:27017/notes_test').hostname,
    ).to.equal('127.0.0.1');
    for (const uri of [
      'mongodb://example.com/notes_test',
      'mongodb://127.0.0.1/production',
      'mongodb://user:secret@127.0.0.1/notes_test',
      'mongodb+srv://example.com/notes_test',
      'mongodb://127.0.0.1/notes_test?replicaSet=production',
    ])
      expect(() => validateTestUri(uri)).to.throw();
  });
});
