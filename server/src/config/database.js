import mongoose from 'mongoose';
import { createModels } from '../models/index.js';
import { AppError } from '../errors/app-error.js';

/** @param {import('pino').Logger} logger */
export function createDatabase(logger) {
  const connection = mongoose.createConnection();
  const models = createModels(connection);
  let initialized = false;
  let closing = false;

  connection.on('error', () =>
    logger.error(
      { event: 'database_error' },
      'I encountered a database connection error.',
    ),
  );
  connection.on('disconnected', () =>
    logger.info(
      { event: 'database_disconnected' },
      'I disconnected from the database.',
    ),
  );
  connection.on('connected', () =>
    logger.info(
      { event: 'database_connected' },
      'I connected to the database.',
    ),
  );

  return {
    connection,
    models,
    /** @param {string} uri */
    async connect(uri) {
      try {
        await connection.openUri(uri, {
          serverSelectionTimeoutMS: 5000,
          connectTimeoutMS: 5000,
          socketTimeoutMS: 10000,
          maxPoolSize: 10,
          autoIndex: false,
          autoCreate: false,
        });
        // createIndexes adds declared indexes without dropping existing indexes or data.
        await models.User.createIndexes();
        await models.Note.createIndexes();
        initialized = true;
      } catch {
        logger.error(
          { event: 'database_startup_failed' },
          'I could not prepare the database.',
        );
        try {
          await connection.close();
        } catch {
          /* Startup will exit unsuccessfully. */
        }
        throw new AppError('DATABASE_UNAVAILABLE');
      }
    },
    async isReady() {
      if (
        closing ||
        !initialized ||
        connection.readyState !== 1 ||
        !connection.db
      )
        return false;
      try {
        await connection.db.command({ ping: 1 }, { timeoutMS: 2000 });
        return !closing && connection.readyState === 1;
      } catch {
        return false;
      }
    },
    async disconnect() {
      closing = true;
      initialized = false;
      await connection.close();
    },
  };
}
