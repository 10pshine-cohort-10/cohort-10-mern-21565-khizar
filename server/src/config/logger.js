import pino from 'pino';

/**
 * @param {{ level?: import("pino").LevelWithSilent, destination?: import("pino").DestinationStream }} [options]
 * @returns {import("pino").Logger}
 */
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
          'csrfToken',
          '*.csrfToken',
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
