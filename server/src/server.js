import { createServer } from 'node:http';
import { createDatabase } from './config/database.js';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { createApp } from './app.js';
import { parseEnvironment } from './config/env.js';
import { createLogger } from './config/logger.js';
import { manageLifecycle } from './lifecycle.js';

dotenv.config({
  path: fileURLToPath(new URL('../.env', import.meta.url)),
  quiet: true,
});

/** @type {import("./config/env.js").Environment} */
let config;

try {
  config = parseEnvironment(process.env);
} catch (error) {
  createLogger().fatal(
    { event: 'configuration_invalid' },
    error instanceof Error
      ? error.message
      : 'Invalid environment configuration.',
  );
  process.exit(1);
}

const logger = createLogger({ level: config.LOG_LEVEL });
const database = createDatabase(logger);
const app = createApp({
  logger,
  isReady: async () =>
    !lifecycle.isShuttingDown() && (await database.isReady()),
});
const server = createServer(app);
const lifecycle = manageLifecycle(server, logger, () => database.disconnect());

server.on('error', () => {
  logger.fatal({ event: 'startup_failed' }, 'I could not start the Notes API.');
  lifecycle.shutdown('startup_failed', 1);
});

try {
  await database.connect(config.MONGODB_URI);
  if (!lifecycle.isShuttingDown()) {
    server.listen(config.PORT, config.HOST, () => {
      logger.info(
        { event: 'server_started', host: config.HOST, port: config.PORT },
        'I started the Notes API.',
      );
    });
  }
} catch {
  if (!lifecycle.isShuttingDown()) {
    lifecycle.shutdown('startup_failed', 1);
  }
}
