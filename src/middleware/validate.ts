import type { NextFunction, Request, RequestHandler, Response } from 'express';
import type { ZodType } from 'zod';

type RequestSchemas = {
  params?: ZodType;
  query?: ZodType;
  body?: ZodType;
};

export function validate(schemas: RequestSchemas): RequestHandler {
  return (req: Request, _res: Response, next: NextFunction): void => {
    try {
      if (schemas.params) {
        req.params = parseAt(schemas.params, req.params, 'params') as typeof req.params;
      }
      if (schemas.query) {
        req.query = parseAt(schemas.query, req.query, 'query') as typeof req.query;
      }
      if (schemas.body) {
        req.body = parseAt(schemas.body, req.body, 'body');
      }
      next();
    } catch (error) {
      next(error);
    }
  };
}

function parseAt(schema: ZodType, value: unknown, location: string): unknown {
  const result = schema.safeParse(value);
  if (result.success) return result.data;

  for (const issue of result.error.issues) {
    issue.path.unshift(location);
  }
  throw result.error;
}
