import pino from 'pino';

export function createLogger({ level = 'info', destination } = {}) {
  return pino(
    {
      level,
      base: { service: 'notes-api' },
      serializers: {
        err: () => ({ type: 'Error' }),
      },
      redact: {
        paths: [
          'password',
          'passwordHash',
          'token',
          'accessToken',
          'refreshToken',
          'secret',
          'session',
          'sessionId',
          'cookie',
          'authorization',
          'MONGODB_URI',
          'SESSION_SECRET',
          'body',
          'content',
          '*.password',
          '*.passwordHash',
          '*.token',
          '*.accessToken',
          '*.refreshToken',
          '*.secret',
          '*.session',
          '*.sessionId',
          '*.cookie',
          '*.authorization',
          '*.body',
          '*.content',
          'req.headers',
          'res.headers',
        ],
        censor: '[REDACTED]',
      },
    },
    destination,
  );
}
