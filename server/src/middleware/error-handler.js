import { ZodError } from 'zod';
import { AppError } from '../errors/app-error.js';

export function notFound(_request, _response, next) {
  next(new AppError('NOT_FOUND'));
}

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
    const parserErrors = {
      'entity.parse.failed': 'INVALID_JSON',
      'entity.too.large': 'PAYLOAD_TOO_LARGE',
      'encoding.unsupported': 'UNSUPPORTED_ENCODING',
      'charset.unsupported': 'UNSUPPORTED_ENCODING',
    };
    failure = new AppError(
      Object.hasOwn(parserErrors, error?.type)
        ? parserErrors[error.type]
        : 'INTERNAL_ERROR',
    );
  }

  response.locals.errorCode = failure.code;
  if (failure.status >= 500) response.err = error || failure;

  if (response.headersSent) {
    response.err = error || failure;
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
