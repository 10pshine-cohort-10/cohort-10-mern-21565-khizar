import { createServer } from 'node:http';
import { createDatabase } from './config/database.js';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { createAuthRouter } from './routes/auth.js';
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
const server = createServer();
const lifecycle = manageLifecycle(server, logger, () => database.disconnect());

server.on('error', () => {
  logger.fatal({ event: 'startup_failed' }, 'I could not start the Notes API.');
  lifecycle.shutdown('startup_failed', 1);
});

try {
  await database.connect(config.MONGODB_URI);
  const routes = await createAuthRouter(database, config);
  const app = createApp({
    logger,
    routes,
    clientOrigin: config.CLIENT_ORIGIN,
    trustedProxyIp: config.TRUSTED_PROXY_IP,
    isReady: () =>
      lifecycle.isShuttingDown() ? Promise.resolve(false) : database.isReady(),
  });
  server.on('request', app);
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
    logger.fatal(
      { event: 'startup_failed' },
      'I could not initialize the Notes API.',
    );
    lifecycle.shutdown('startup_failed', 1);
  }
}
