export class HttpError extends Error {
  constructor(
    public readonly status: number,
    public readonly error: string,
    message: string
  ) {
    super(message);
    this.name = 'HttpError';
  }
}

export const badRequest = (message: string): HttpError =>
  new HttpError(400, 'Bad Request', message);

export const forbidden = (message: string): HttpError =>
  new HttpError(403, 'Forbidden', message);

export const notFound = (message: string): HttpError =>
  new HttpError(404, 'Not Found', message);

export const conflict = (message: string): HttpError =>
  new HttpError(409, 'Conflict', message);
