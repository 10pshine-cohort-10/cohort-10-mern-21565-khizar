import { fork, execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { expect } from 'chai';

/**
 * @param {import("./types.js").Scenario} scenario
 * @returns {Promise<import("./types.js").ScenarioResult>}
 */
function runScenario(scenario) {
  return new Promise((resolve, reject) => {
    const child = fork(
      fileURLToPath(new URL('./fixtures/lifecycle.js', import.meta.url)),
      [],
      { silent: true },
    );
    let output = '';
    let errors = '';
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      reject(new Error('Child shutdown timed out'));
    }, 5000);
    child.stdout?.on('data', (chunk) => {
      output += chunk;
    });
    child.stderr?.on('data', (chunk) => {
      errors += chunk;
    });
    child.once('message', () => child.send(scenario));
    child.once('error', reject);
    child.once('close', (code) => {
      clearTimeout(timer);
      resolve({
        code,
        output,
        errors,
        records: output
          .trim()
          .split('\n')
          .filter(Boolean)
          .map((line) => JSON.parse(line)),
      });
    });
  });
}

describe('Process lifecycle', function () {
  this.timeout(7000);

  it('logs SIGTERM shutdown and exits cleanly', async () => {
    const result = await runScenario('signal');
    expect(result.code).to.equal(0);
    expect(result.errors).to.equal('');
    expect(result.records.map((record) => record.event)).to.include(
      'shutdown_started',
    );
  });

  for (const [scenario, event] of /** @type {const} */ ([
    ['exception', 'uncaught_exception'],
    ['rejection', 'unhandled_rejection'],
  ])) {
    it(`logs ${event} once and exits unsuccessfully without leaking its reason`, async () => {
      const result = await runScenario(scenario);
      expect(result.code).to.equal(1);
      expect(result.errors).to.equal('');
      expect(result.output).not.to.include('private-fatal-secret');
      expect(
        result.records.filter((record) => record.event === event),
      ).to.have.length(1);
      expect(
        result.records.find((record) => record.event === event)?.level,
      ).to.equal(60);
    });
  }

  it('logs invalid configuration safely and exits before listening', async () => {
    /** @type {(Error & { code?: string | number, stdout: string }) | undefined} */
    let failure;
    try {
      await promisify(execFile)(
        process.execPath,
        [fileURLToPath(new URL('../src/server.js', import.meta.url))],
        {
          env: {
            ...process.env,
            PORT: 'private-invalid-port',
            SESSION_SECRET: 's'.repeat(32),
            MONGODB_URI: 'mongodb://127.0.0.1:27017/notes_test',
          },
        },
      );
    } catch (error) {
      if (
        !(error instanceof Error) ||
        !('stdout' in error) ||
        typeof error.stdout !== 'string'
      )
        throw error;
      failure = Object.assign(error, {
        stdout: error.stdout,
        code:
          'code' in error &&
          (typeof error.code === 'number' || typeof error.code === 'string')
            ? error.code
            : undefined,
      });
    }
    if (!failure) throw new Error('Expected startup to fail');
    expect(failure.code).to.equal(1);
    expect(failure.stdout).not.to.include('private-invalid-port');
    expect(JSON.parse(failure.stdout).event).to.equal('configuration_invalid');
  });
});
