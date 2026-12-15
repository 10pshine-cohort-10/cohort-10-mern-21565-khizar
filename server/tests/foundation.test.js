import { expect } from 'chai';
import request from 'supertest';
import { createLogger } from '../src/config/logger.js';
import { createApp } from '../src/app.js';
import { parseEnvironment } from '../src/config/env.js';

describe('Application foundation', () => {
  it('serves an uncached health response without framework identification', async () => {
    /** @type {import("./types.js").TestResponse<{ status: "ok" }>} */
    const response = await request(
      createApp({ logger: createLogger({ level: 'silent' }) }),
    )
      .get('/api/health')
      .expect('Content-Type', /json/)
      .expect('Cache-Control', 'no-store')
      .expect(200);

    expect(response.body).to.deep.equal({ status: 'ok' });
    expect(response.headers).not.to.have.property('x-powered-by');
  });

  it('returns not found for unknown routes', async () => {
    await request(createApp({ logger: createLogger({ level: 'silent' }) }))
      .get('/api/missing')
      .expect(404);
  });
});

describe('Environment configuration', () => {
  it('provides local defaults without requiring future module secrets', () => {
    expect(parseEnvironment({})).to.deep.equal({
      NODE_ENV: 'development',
      HOST: '127.0.0.1',
      PORT: 3000,
      LOG_LEVEL: 'info',
    });
  });

  it('reads explicit settings and excludes unrelated environment values', () => {
    const config = parseEnvironment({
      NODE_ENV: 'production',
      HOST: '0.0.0.0',
      PORT: '8080',
      UNRELATED_SECRET: 'never-return-this',
    });

    expect(config).to.deep.equal({
      NODE_ENV: 'production',
      HOST: '0.0.0.0',
      PORT: 8080,
      LOG_LEVEL: 'info',
    });
    expect(Object.isFrozen(config)).to.equal(true);
  });

  for (const port of ['', 'abc', '0', '-1', '65536', '3.5']) {
    it(`rejects invalid port ${JSON.stringify(port)}`, () => {
      expect(() => parseEnvironment({ PORT: port })).to.throw(
        'I cannot start with invalid environment settings: PORT',
      );
    });
  }

  it('rejects invalid modes without leaking their values', () => {
    expect(() =>
      parseEnvironment({ NODE_ENV: 'sensitive-invalid-value' }),
    ).to.throw(/^I cannot start with invalid environment settings: NODE_ENV$/);
  });

  it('rejects an empty host', () => {
    expect(() => parseEnvironment({ HOST: ' ' })).to.throw(
      'I cannot start with invalid environment settings: HOST',
    );
  });

  it('accepts a configured log level and rejects unknown levels', () => {
    expect(parseEnvironment({ LOG_LEVEL: 'warn' }).LOG_LEVEL).to.equal('warn');
    expect(() => parseEnvironment({ LOG_LEVEL: 'verbose' })).to.throw(
      'I cannot start with invalid environment settings: LOG_LEVEL',
    );
  });
});
