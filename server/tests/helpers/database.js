import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { MongoMemoryServer } from 'mongodb-memory-server-core';
import { createDatabase } from '../../src/config/database.js';
import { createLogger } from '../../src/config/logger.js';

/** @param {string} uri */
export function validateTestUri(uri) {
  let url;
  try {
    url = new URL(uri);
  } catch {
    throw new Error('I need a valid local test database URI.');
  }
  if (
    url.protocol !== 'mongodb:' ||
    !['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname) ||
    url.pathname !== '/notes_test' ||
    url.username ||
    url.password ||
    url.search ||
    url.hash
  ) {
    throw new Error(
      'I only run database tests against a local /notes_test URI without credentials or options.',
    );
  }
  return url;
}

export async function setupDatabase() {
  if (process.env.NODE_ENV === 'production') {
    throw new Error('I cannot run database tests in production mode.');
  }
  const name = `notes_test_${randomUUID().replaceAll('-', '')}`;
  /** @type {MongoMemoryServer | undefined} */
  let memory;
  let uri;
  if (process.env.TEST_MONGODB_URI) {
    const url = validateTestUri(process.env.TEST_MONGODB_URI);
    url.pathname = `/${name}`;
    uri = url.toString();
  } else {
    memory = await MongoMemoryServer.create({
      binary: {
        downloadDir: fileURLToPath(
          new URL(
            '../../../node_modules/.cache/mongodb-binaries',
            import.meta.url,
          ),
        ),
      },
      instance: { dbName: name, ip: '127.0.0.1' },
    });
    uri = memory.getUri(name);
  }
  const database = createDatabase(createLogger({ level: 'silent' }));
  try {
    await database.connect(uri);
  } catch (error) {
    await memory?.stop();
    throw error;
  }
  return {
    database,
    uri,
    async cleanup() {
      try {
        if (
          database.connection.name !== name ||
          !name.startsWith('notes_test_')
        ) {
          throw new Error('I refused to clean an unexpected database.');
        }
        await database.connection.dropDatabase();
      } finally {
        await database.disconnect();
        await memory?.stop();
      }
    },
  };
}
