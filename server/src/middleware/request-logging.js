import { randomUUID } from 'node:crypto';
import { pinoHttp } from 'pino-http';

/**
 * @param {import("pino").Logger} logger
 * @returns {import("express").RequestHandler}
 */
export function requestLogging(logger) {
  /**
   * @param {import("express").Request} request
   * @param {import("express").Response} response
   * @param {import("../types.js").CompletionRecord} record
   */
  const completion = (request, response, record) => ({
    ...record,
    route:
      typeof request.route?.path === 'string'
        ? request.route.path
        : '[unmatched]',
    ...(response.locals.errorCode
      ? { errorCode: response.locals.errorCode }
      : {}),
  });

  /** @type {import("pino-http").Options<import("express").Request, import("express").Response>} */
  const options = {
    logger,
    quietReqLogger: true,
    wrapSerializers: false,
    genReqId: (_request, response) => {
      const id = randomUUID();
      response.setHeader('X-Request-Id', id);
      return id;
    },
    serializers: {
      req: (request) => ({ id: request.id, method: request.method }),
      res: (response) => ({ statusCode: response.statusCode }),
      err: () => ({ type: 'Error' }),
    },
    customLogLevel: (_request, response, error) => {
      if (error || response.err || response.statusCode >= 500) return 'error';
      if (response.statusCode >= 400) return 'warn';
      return 'info';
    },
    customSuccessMessage: () => 'I completed an HTTP request.',
    customErrorMessage: () => 'I could not complete an HTTP request.',
    customSuccessObject: completion,
    customErrorObject: (request, response, _error, record) =>
      completion(request, response, record),
  };
  return pinoHttp(options);
}
