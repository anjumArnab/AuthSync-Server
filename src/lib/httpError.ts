export class HttpError extends Error {
  constructor(
    public readonly status: number,
    public readonly error: string,
    message: string,
    public readonly code?: string
  ) {
    super(message);
    this.name = 'HttpError';
  }
}

export const badRequest = (message: string): HttpError =>
  new HttpError(400, 'Bad Request', message);

export const reauthRequired = (message: string): HttpError =>
  new HttpError(401, 'Reauthentication Required', message, 'REAUTH_REQUIRED');

export const forbidden = (message: string): HttpError =>
  new HttpError(403, 'Forbidden', message);

export const notFound = (message: string): HttpError =>
  new HttpError(404, 'Not Found', message);

export const conflict = (message: string): HttpError =>
  new HttpError(409, 'Conflict', message);
