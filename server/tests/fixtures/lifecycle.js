import { createApp } from '../../src/app.js';
import { createLogger } from '../../src/config/logger.js';
import { manageLifecycle } from '../../src/lifecycle.js';

const logger = createLogger();
const server = createApp({ logger }).listen(0, '127.0.0.1', () =>
  process.send?.('ready'),
);
manageLifecycle(server, logger);
/** @param {import('../types.js').Scenario} message */
function handleScenario(message) {
  if (message === 'exception') throw new Error('private-fatal-secret');
  if (message === 'rejection')
    Promise.reject(new Error('private-fatal-secret'));
  if (message === 'signal') {
    process.disconnect();
    process.kill(process.pid, 'SIGTERM');
  }
}
process.on('message', (message) => {
  if (
    message === 'signal' ||
    message === 'exception' ||
    message === 'rejection'
  ) {
    handleScenario(message);
  }
});
