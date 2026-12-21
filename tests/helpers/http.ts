import type { NextApiRequest, NextApiResponse } from "next";
import type { RouteContext } from "@/platform/middleware/api-handler";

export interface CapturedResponse {
  status?: number;
  body?: unknown;
}

/** A minimal NextApiResponse that records status and JSON body. */
export function fakeResponse(): { res: NextApiResponse; result: CapturedResponse } {
  const result: CapturedResponse = {};
  const res = {
    status(code: number) {
      result.status = code;
      return res;
    },
    json(body: unknown) {
      result.body = body;
      return res;
    },
    end() {
      return res;
    },
  } as unknown as NextApiResponse;
  return { res, result };
}

export function fakeRequest(init: { method?: string; query?: Record<string, string>; body?: unknown } = {}): NextApiRequest {
  return {
    method: init.method ?? "GET",
    query: init.query ?? {},
    body: init.body,
    headers: { "user-agent": "vitest" },
    socket: { remoteAddress: "127.0.0.1" },
  } as unknown as NextApiRequest;
}

const noop = () => {};
export const testContext: RouteContext = {
  requestId: "test-request",
  log: { debug: noop, info: noop, warn: noop, error: noop, child: () => testContext.log },
};
