import { Writable } from 'node:stream';
import { expect } from 'chai';
import { Router } from 'express';
import request from 'supertest';
import { z } from 'zod';
import { createApp } from '../src/app.js';
import { createLogger } from '../src/config/logger.js';
import { AppError } from '../src/errors/app-error.js';

/**
 * @param {import("pino").LevelWithSilent} [level]
 * @returns {{ app: import("express").Express, logger: import("pino").Logger, records: import("./types.js").LogRecord[] }}
 */
function setup(level = 'info') {
  /** @type {import("./types.js").LogRecord[]} */
  const records = [];
  const destination = new Writable({
    write(chunk, _encoding, callback) {
      records.push(JSON.parse(chunk.toString()));
      callback();
    },
  });
  const logger = createLogger({ level, destination });
  const routes = Router();

  routes.get('/failure', async () => {
    throw new Error('private-password private-note mongodb://private-db');
  });
  routes.get('/expected', () => {
    throw new AppError('NOT_FOUND');
  });
  routes.post('/validate', (req, res) => {
    z.object({ title: z.string().min(1) }).parse(req.body);
    res.json({ status: 'ok' });
  });
  routes.get('/notes/:id', (_req, res) =>
    res.json({ content: 'private-response' }),
  );
  routes.get('/forged', () => {
    throw { status: 401, message: 'private-message', type: 'constructor' };
  });
  routes.get('/partial', (_req, res) => {
    res.write('started');
    throw new Error('private-stream-error');
  });

  return { app: createApp({ logger, routes }), logger, records };
}

describe('Request logging', () => {
  it('assigns independent server-generated IDs and logs status, timing, and route once', async () => {
    const { app, records } = setup();
    const first = await request(app)
      .get('/api/health')
      .set('X-Request-Id', 'untrusted-id')
      .expect(200);
    const second = await request(app).get('/api/health').expect(200);
    expect(first.headers['x-request-id']).to.match(/^[0-9a-f-]{36}$/);
    expect(second.headers['x-request-id']).not.to.equal(
      first.headers['x-request-id'],
    );
    expect(records).to.have.length(2);
    expect(records[0]).to.include({
      level: 30,
      route: '/api/health',
      reqId: first.headers['x-request-id'],
    });
    expect(records[0].responseTime).to.be.a('number');
    expect(records[0].res?.statusCode).to.equal(200);
    expect(JSON.stringify(records)).not.to.include('untrusted-id');
  });

  it('omits credentials, query values, route parameters, and response bodies', async () => {
    const { app, records } = setup();
    await request(app)
      .get('/api/notes/private-id?token=private-query')
      .set('Authorization', 'Bearer private-token')
      .set('Cookie', 'session=private-cookie')
      .expect(200);
    expect(records[0].route).to.equal('/notes/:id');
    expect(JSON.stringify(records)).not.to.include('private-');
  });

  it('redacts sensitive structured application fields', () => {
    const { logger, records } = setup();
    logger.info(
      {
        password: 'private-pass',
        token: 'private-token',
        content: 'private-note',
        user: { passwordHash: 'private-hash' },
        req: { headers: { cookie: 'private-cookie' }, body: 'private-body' },
        err: new Error('private-exception'),
        SESSION_SECRET: 'private-secret',
        MONGODB_URI: 'private-uri',
      },
      'I recorded an event.',
    );
    expect(JSON.stringify(records)).not.to.include('private-');
    expect(records[0].password).to.equal('[REDACTED]');
    expect(records[0].err).to.deep.equal({ type: 'Error' });
  });

  it('respects the configured log level', async () => {
    const { app, records } = setup('error');
    await request(app).get('/api/health').expect(200);
    await request(app).get('/missing').expect(404);
    expect(records).to.have.length(0);
    await request(app).get('/api/failure').expect(500);
    expect(records).to.have.length(1);
    expect(records[0].level).to.equal(50);
  });
});

describe('Global error handling', () => {
  it('returns a safe JSON 404 with a matching request ID and warning log', async () => {
    const { app, records } = setup();
    /** @type {import("./types.js").TestResponse<import("../src/types.js").ErrorResponse>} */
    const response = await request(app)
      .get('/private-path?token=private-query')
      .expect(404);
    expect(response.body.error).to.deep.equal({
      code: 'NOT_FOUND',
      message: 'I could not find the requested resource.',
      requestId: response.headers['x-request-id'],
    });
    expect(records).to.have.length(1);
    expect(records[0]).to.include({
      level: 40,
      errorCode: 'NOT_FOUND',
      route: '[unmatched]',
    });
    expect(JSON.stringify(records)).not.to.include('private-');
  });

  it('maps known application failures without logging them twice', async () => {
    const { app, records } = setup();
    await request(app).get('/api/expected').expect(404);
    expect(records).to.have.length(1);
    expect(records[0].level).to.equal(40);
  });

  it('maps schema validation failures without returning submitted values', async () => {
    const { app, records } = setup();
    /** @type {import("./types.js").TestResponse<import("../src/types.js").ErrorResponse>} */
    const response = await request(app)
      .post('/api/validate')
      .send({ title: 42, password: 'private-password' })
      .expect(400);
    expect(response.body.error.code).to.equal('VALIDATION_ERROR');
    expect(response.body.error.fields).to.deep.equal([
      { field: 'title', message: 'I need a valid value.' },
    ]);
    expect(JSON.stringify({ response: response.body, records })).not.to.include(
      'private-password',
    );
  });

  it('maps malformed JSON without exposing the raw body', async () => {
    const { app, records } = setup();
    /** @type {import("./types.js").TestResponse<import("../src/types.js").ErrorResponse>} */
    const response = await request(app)
      .post('/api/validate')
      .set('Content-Type', 'application/json')
      .send('{"password":"private-password"')
      .expect(400);
    expect(response.body.error.code).to.equal('INVALID_JSON');
    expect(JSON.stringify({ response: response.body, records })).not.to.include(
      'private-password',
    );
  });

  it('rejects oversized JSON with a safe 413', async () => {
    const { app, records } = setup();
    /** @type {import("./types.js").TestResponse<import("../src/types.js").ErrorResponse>} */
    const response = await request(app)
      .post('/api/validate')
      .send({ title: 'x'.repeat(103_000) })
      .expect(413);
    expect(response.body.error.code).to.equal('PAYLOAD_TOO_LARGE');
    expect(JSON.stringify(records)).not.to.include('xxxxx');
  });

  it('rejects unsupported request encodings', async () => {
    const { app } = setup();
    /** @type {import("./types.js").TestResponse<import("../src/types.js").ErrorResponse>} */
    const response = await request(app)
      .post('/api/validate')
      .set('Content-Encoding', 'unsupported')
      .send({ title: 'test' })
      .expect(415);
    expect(response.body.error.code).to.equal('UNSUPPORTED_ENCODING');
  });

  it('handles async exceptions without exposing messages, stacks, or duplicate error logs', async () => {
    const { app, records } = setup();
    app.set('env', 'production');
    /** @type {import("./types.js").TestResponse<import("../src/types.js").ErrorResponse>} */
    const response = await request(app).get('/api/failure').expect(500);
    expect(response.body.error.code).to.equal('INTERNAL_ERROR');
    expect(response.body.error.requestId).to.equal(
      response.headers['x-request-id'],
    );
    expect(response.body.error).not.to.have.property('stack');
    expect(JSON.stringify({ response: response.body, records })).not.to.include(
      'private-',
    );
    expect(records).to.have.length(1);
    expect(records[0]).to.include({ level: 50, errorCode: 'INTERNAL_ERROR' });
  });

  it('does not trust arbitrary status codes or inherited error definitions', async () => {
    const { app } = setup();
    /** @type {import("./types.js").TestResponse<import("../src/types.js").ErrorResponse>} */
    const response = await request(app).get('/api/forged').expect(500);
    expect(response.body.error.code).to.equal('INTERNAL_ERROR');
    expect(new AppError('constructor').code).to.equal('INTERNAL_ERROR');
  });

  it('closes a partial response and records its failure once', async () => {
    const { app, records } = setup();
    let connectionError;
    try {
      await request(app).get('/api/partial');
    } catch (error) {
      connectionError = error;
    }
    expect(connectionError).to.be.instanceOf(Error);
    await new Promise((resolve) => setImmediate(resolve));
    expect(records).to.have.length(1);
    expect(records[0].level).to.equal(50);
    expect(JSON.stringify(records)).not.to.include('private-stream-error');
  });
});
