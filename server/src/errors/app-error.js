const definitions = {
  ORIGIN_DENIED: {
    status: 403,
    message: 'I cannot accept requests from this origin.',
  },
  INVALID_CSRF: {
    status: 403,
    message: 'I need a valid security token to continue.',
  },
  RATE_LIMITED: { status: 429, message: 'I need to wait before trying again.' },
  HTTPS_REQUIRED: {
    status: 403,
    message: 'I need a secure connection to access my account.',
  },
  INVALID_CREDENTIALS: {
    status: 401,
    message: 'I could not sign in with that email and password.',
  },
  UNAUTHENTICATED: { status: 401, message: 'I need to sign in to continue.' },
  ACCOUNT_CHANGED: {
    status: 409,
    message:
      'My signed-in account changed. I need to check the active account before continuing.',
  },
  NOTE_CHANGED: {
    status: 409,
    message: 'The note changed. I need to reopen it before deleting it.',
  },
  CONFLICT: {
    status: 409,
    message: 'I cannot save a record with values already in use.',
  },
  DATABASE_UNAVAILABLE: {
    status: 503,
    message: 'I cannot reach the database right now.',
  },
  NOT_FOUND: {
    status: 404,
    message: 'I could not find the requested resource.',
  },
  VALIDATION_ERROR: {
    status: 400,
    message: 'I need valid values before I can continue.',
  },
  INVALID_JSON: {
    status: 400,
    message: 'I could not read the request as valid JSON.',
  },
  PAYLOAD_TOO_LARGE: {
    status: 413,
    message: 'I cannot accept a request this large.',
  },
  UNSUPPORTED_ENCODING: {
    status: 415,
    message: 'I cannot read this request encoding.',
  },
  INTERNAL_ERROR: {
    status: 500,
    message: 'I could not complete the request. I can try again later.',
  },
};

/** @typedef {keyof typeof definitions} ErrorCode */
export class AppError extends Error {
  /** @param {string} code */
  constructor(code) {
    const safeCode = Object.hasOwn(definitions, code)
      ? /** @type {ErrorCode} */ (code)
      : 'INTERNAL_ERROR';
    const definition = definitions[safeCode];
    super(definition.message);
    this.name = 'AppError';
    /** @type {ErrorCode} */
    this.code = safeCode;
    this.status = definition.status;
  }
}
