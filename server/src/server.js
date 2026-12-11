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
const server = createApp({ logger }).listen(config.PORT, config.HOST, () => {
  logger.info(
    { event: 'server_started', host: config.HOST, port: config.PORT },
    'I started the Notes API.',
  );
});

server.on('error', (error) => {
  logger.fatal(
    { event: 'startup_failed', code: 'code' in error ? error.code : undefined },
    'I could not start the Notes API.',
  );
  process.exitCode = 1;
});

manageLifecycle(server, logger);
