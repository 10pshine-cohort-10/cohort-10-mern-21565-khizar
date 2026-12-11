import { ZodError } from 'zod';
import { AppError } from '../errors/app-error.js';

/** @type {import("express").RequestHandler} */
export function notFound(_request, _response, next) {
  return next(new AppError('NOT_FOUND'));
}

/**
 * @param {unknown} error
 * @param {import("express").Request} request
 * @param {import("express").Response<import("../types.js").ErrorResponse>} response
 * @param {import("express").NextFunction} _next
 */
export function errorHandler(error, request, response, _next) {
  let failure;
  let fields;

  if (error instanceof AppError) {
    failure = error;
  } else if (error instanceof ZodError) {
    failure = new AppError('VALIDATION_ERROR');
    fields = error.issues.map((issue) => ({
      field: issue.path.join('.'),
      message: 'I need a valid value.',
    }));
  } else {
    /** @type {Record<string, import("../errors/app-error.js").ErrorCode>} */
    const parserErrors = {
      'entity.parse.failed': 'INVALID_JSON',
      'entity.too.large': 'PAYLOAD_TOO_LARGE',
      'encoding.unsupported': 'UNSUPPORTED_ENCODING',
      'charset.unsupported': 'UNSUPPORTED_ENCODING',
    };
    const parserType =
      error && typeof error === 'object' && 'type' in error
        ? error.type
        : undefined;
    failure = new AppError(
      typeof parserType === 'string' && Object.hasOwn(parserErrors, parserType)
        ? parserErrors[parserType]
        : 'INTERNAL_ERROR',
    );
  }

  response.locals.errorCode = failure.code;
  if (failure.status >= 500)
    response.err = error instanceof Error ? error : failure;

  if (response.headersSent) {
    response.err = error instanceof Error ? error : failure;
    response.destroy();
    return;
  }

  response
    .set('Cache-Control', 'no-store')
    .status(failure.status)
    .json({
      error: {
        code: failure.code,
        message: failure.message,
        requestId: request.id,
        ...(fields ? { fields } : {}),
      },
    });
}
