import { z } from "zod";

/** Throw this from any route; the error handler turns it into a JSON response. */
export class HttpError extends Error {
  constructor(
    readonly statusCode: number,
    readonly code: string,
    message: string,
    readonly details?: unknown,
  ) {
    super(message);
  }
}

export const badRequest = (message: string, details?: unknown) =>
  new HttpError(400, "bad_request", message, details);
export const unauthorized = (message = "Please sign in") => new HttpError(401, "unauthorized", message);
export const forbidden = (message = "You do not have access to this") =>
  new HttpError(403, "forbidden", message);
export const notFound = (message = "Not found") => new HttpError(404, "not_found", message);
export const conflict = (message: string) => new HttpError(409, "conflict", message);

/** Validate input with a Zod schema; throws a 400 with field errors on failure. */
export function parse<T extends z.ZodType>(schema: T, data: unknown): z.infer<T> {
  const result = schema.safeParse(data);
  if (!result.success) {
    const first = result.error.issues[0]?.message ?? "Invalid input";
    throw badRequest(first, z.flattenError(result.error).fieldErrors);
  }
  return result.data;
}
