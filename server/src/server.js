import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { createApp } from './app.js';
import { parseEnvironment } from './config/env.js';

dotenv.config({
  path: fileURLToPath(new URL('../.env', import.meta.url)),
  quiet: true,
});

let config;

try {
  config = parseEnvironment(process.env);
} catch (error) {
  console.error(error.message);
  process.exit(1);
}

const server = createApp().listen(config.PORT, config.HOST, () => {
  console.info(`Notes API listening on http://${config.HOST}:${config.PORT}`);
});

server.on('error', (error) => {
  console.error(`Unable to start Notes API (${error.code || 'UNKNOWN'}).`);
  process.exitCode = 1;
});

let shuttingDown = false;

function shutdown(signal) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.info(`Received ${signal}; closing the HTTP server.`);

  const deadline = setTimeout(() => {
    console.error('HTTP shutdown exceeded the 10-second deadline.');
    server.closeAllConnections();
    process.exit(1);
  }, 10_000);
  deadline.unref();

  server.close((error) => {
    clearTimeout(deadline);
    if (error) {
      console.error('HTTP server could not shut down cleanly.');
      process.exitCode = 1;
    }
  });
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
