import { fork } from 'node:child_process';
import { fileURLToPath } from 'node:url';

/**
 * @param {string} uri
 * @param {number} port
 * @param {boolean} [stopWhenReady]
 * @param {boolean} [stopDuringIndexes]
 * @returns {Promise<{ code: number | null, output: string, errors: string }>}
 */
export function runServer(
  uri,
  port,
  stopWhenReady = false,
  stopDuringIndexes = false,
) {
  return new Promise((resolve, reject) => {
    const child = fork(
      fileURLToPath(new URL('../../src/server.js', import.meta.url)),
      [],
      {
        silent: true,
        execArgv: stopDuringIndexes
          ? [
              '--import',
              new URL('../fixtures/pending-indexes.js', import.meta.url).href,
            ]
          : [],
        env: {
          ...process.env,
          NODE_ENV: 'test',
          HOST: '127.0.0.1',
          PORT: String(port),
          SESSION_SECRET: 's'.repeat(32),
          MONGODB_URI: uri,
          LOG_LEVEL: 'info',
        },
      },
    );
    let output = '';
    let errors = '';
    let signaled = false;
    const timeout = setTimeout(() => {
      child.kill('SIGKILL');
      reject(new Error('I timed out waiting for the test server to exit.'));
    }, 15000);
    child.stdout?.on('data', (/** @type {Buffer} */ chunk) => {
      output += chunk.toString();
      if (
        stopWhenReady &&
        !signaled &&
        output.includes('"event":"server_started"')
      ) {
        signaled = true;
        child.kill('SIGTERM');
      }
    });
    child.on('message', (message) => {
      if (stopDuringIndexes && message === 'indexes_pending' && !signaled) {
        signaled = true;
        child.kill('SIGTERM');
      }
    });
    child.stderr?.on('data', (/** @type {Buffer} */ chunk) => {
      errors += chunk.toString();
    });
    child.once('error', (error) => {
      clearTimeout(timeout);
      reject(error);
    });
    child.once('close', (code) => {
      clearTimeout(timeout);
      resolve({ code, output, errors });
    });
  });
}
