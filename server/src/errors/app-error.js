const definitions = {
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

export class AppError extends Error {
  constructor(code) {
    const recognized = Object.hasOwn(definitions, code);
    const definition = recognized
      ? definitions[code]
      : definitions.INTERNAL_ERROR;
    super(definition.message);
    this.name = 'AppError';
    this.code = recognized ? code : 'INTERNAL_ERROR';
    this.status = definition.status;
  }
}
