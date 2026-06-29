export class HttpError extends Error {
  constructor(statusCode, message, code = "ERROR") {
    super(message);
    this.name = "HttpError";
    // Routes throw this when they want a specific HTTP response instead of a generic 500.
    this.statusCode = statusCode;
    this.code = code;
  }
}

export function isHttpError(error) {
  return error instanceof HttpError;
}
