import { randomUUID } from "node:crypto";
import type { NextApiHandler, NextApiRequest, NextApiResponse } from "next";
import { ZodError, type z } from "zod";
import { AppError, MethodNotAllowedError, TooManyRequestsError, ValidationError } from "@/platform/errors/app.errors";
import { logger as rootLogger, type Logger } from "@/platform/utils/logger";

/**
 * Shared controller wrapper for every `pages/api/v1` route:
 * method dispatch, request id, standard response and error format, logging, no-store caching.
 */

export const HTTP_METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE"] as const;
export type HttpMethod = (typeof HTTP_METHODS)[number];

export interface RouteContext {
  requestId: string;
  log: Logger;
}

export type RouteHandler = (req: NextApiRequest, res: NextApiResponse, ctx: RouteContext) => Promise<void>;
export type RouteHandlers = Partial<Record<HttpMethod, RouteHandler>>;

export interface ErrorBody {
  error: { code: string; message: string; details?: unknown };
}

export interface ApiRouteOptions {
  logger?: Logger;
}

function isHttpMethod(value: string | undefined): value is HttpMethod {
  return value !== undefined && (HTTP_METHODS as readonly string[]).includes(value);
}

function zodDetails(error: ZodError): Array<{ path: string; message: string }> {
  return error.issues.map((issue) => ({ path: issue.path.join("."), message: issue.message }));
}

/** Maps any thrown value to a status code and the standard error body. Unknown errors never leak details. */
export function toErrorResponse(error: unknown): { status: number; body: ErrorBody } {
  if (error instanceof AppError) {
    return {
      status: error.status,
      body: {
        error: {
          code: error.code,
          message: error.message,
          ...(error.details !== undefined ? { details: error.details } : {}),
        },
      },
    };
  }
  if (error instanceof ZodError) {
    return {
      status: 400,
      body: { error: { code: "VALIDATION_ERROR", message: "The request is invalid.", details: zodDetails(error) } },
    };
  }
  return {
    status: 500,
    body: { error: { code: "INTERNAL_ERROR", message: "Something went wrong. Please try again later." } },
  };
}

export function apiRoute(handlers: RouteHandlers, options: ApiRouteOptions = {}): NextApiHandler {
  const allowed = HTTP_METHODS.filter((method) => handlers[method] !== undefined);
  const baseLogger = options.logger ?? rootLogger;

  return async (req, res) => {
    const requestId = randomUUID();
    const log = baseLogger.child({ requestId, method: req.method, path: req.url?.split("?")[0] });
    res.setHeader("X-Request-Id", requestId);
    res.setHeader("Cache-Control", "no-store");

    try {
      const method = req.method;
      const handler = isHttpMethod(method) ? handlers[method] : undefined;
      if (!handler) {
        throw new MethodNotAllowedError(allowed);
      }
      await handler(req, res, { requestId, log });
    } catch (error: unknown) {
      if (error instanceof MethodNotAllowedError) {
        res.setHeader("Allow", error.allowed.join(", "));
      }
      if (error instanceof TooManyRequestsError && error.retryAfterSeconds !== undefined) {
        res.setHeader("Retry-After", String(error.retryAfterSeconds));
      }
      const { status, body } = toErrorResponse(error);
      if (status >= 500) {
        log.error("request.failed", { error });
      } else {
        log.info("request.rejected", { status, code: body.error.code });
      }
      if (!res.headersSent) {
        res.status(status).json(body);
      }
    }
  };
}

/** Standard success response: `{ data, meta? }`. */
export function sendData<T>(res: NextApiResponse, status: number, data: T, meta?: Record<string, unknown>): void {
  res.status(status).json(meta === undefined ? { data } : { data, meta });
}

export function sendNoContent(res: NextApiResponse): void {
  res.status(204).end();
}

/** Validates request input against a Zod DTO; throws a 400 ValidationError with field details. */
export function parseInput<TSchema extends z.ZodType>(schema: TSchema, input: unknown): z.infer<TSchema> {
  const result = schema.safeParse(input);
  if (!result.success) {
    throw new ValidationError("The request is invalid.", zodDetails(result.error));
  }
  return result.data;
}
