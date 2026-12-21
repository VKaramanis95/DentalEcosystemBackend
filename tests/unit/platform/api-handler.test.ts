import type { NextApiRequest, NextApiResponse } from "next";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { ForbiddenError, NotFoundError } from "@/platform/errors/app.errors";
import { apiRoute, parseInput, sendData } from "@/platform/middleware/api-handler";
import { createLogger } from "@/platform/utils/logger";

interface FakeResponse {
  statusCode: number;
  body: unknown;
  headers: Record<string, string>;
  headersSent: boolean;
}

function call(handler: ReturnType<typeof apiRoute>, method: string): Promise<FakeResponse> {
  const result: FakeResponse = { statusCode: 200, body: undefined, headers: {}, headersSent: false };
  const res = {
    get headersSent() {
      return result.headersSent;
    },
    setHeader(name: string, value: string) {
      result.headers[name.toLowerCase()] = value;
      return res;
    },
    status(code: number) {
      result.statusCode = code;
      return res;
    },
    json(body: unknown) {
      result.body = body;
      result.headersSent = true;
      return res;
    },
    end() {
      result.headersSent = true;
      return res;
    },
  } as unknown as NextApiResponse;
  const req = { method, url: "/api/v1/test?x=1", headers: {} } as unknown as NextApiRequest;
  return Promise.resolve(handler(req, res)).then(() => result);
}

const quiet = { logger: createLogger("error") };

describe("apiRoute", () => {
  it("calls the handler for an allowed method and sets no-store and a request id", async () => {
    const handler = apiRoute({ GET: async (_req, res) => sendData(res, 200, { ok: true }) }, quiet);
    const result = await call(handler, "GET");
    expect(result.statusCode).toBe(200);
    expect(result.body).toEqual({ data: { ok: true } });
    expect(result.headers["cache-control"]).toBe("no-store");
    expect(result.headers["x-request-id"]).toMatch(/[0-9a-f-]{36}/);
  });

  it("returns 405 with an Allow header for other methods", async () => {
    const handler = apiRoute({ GET: async () => {}, PATCH: async () => {} }, quiet);
    const result = await call(handler, "DELETE");
    expect(result.statusCode).toBe(405);
    expect(result.headers.allow).toBe("GET, PATCH");
    expect(result.body).toEqual({ error: { code: "METHOD_NOT_ALLOWED", message: expect.any(String) } });
  });

  it.each([
    [new ForbiddenError(), 403, "FORBIDDEN"],
    [new NotFoundError("User"), 404, "NOT_FOUND"],
  ])("maps %s to its status and code", async (error, status, code) => {
    const handler = apiRoute({ GET: async () => Promise.reject(error) }, quiet);
    const result = await call(handler, "GET");
    expect(result.statusCode).toBe(status);
    expect(result.body).toEqual({ error: expect.objectContaining({ code }) });
  });

  it("hides the details of unexpected errors", async () => {
    const handler = apiRoute({ GET: async () => Promise.reject(new Error("db password is hunter2")) }, quiet);
    const result = await call(handler, "GET");
    expect(result.statusCode).toBe(500);
    expect(JSON.stringify(result.body)).not.toContain("hunter2");
    expect(result.body).toEqual({ error: { code: "INTERNAL_ERROR", message: expect.any(String) } });
  });

  it("returns 400 with field details for invalid input", async () => {
    const Body = z.object({ name: z.string().min(1) });
    const handler = apiRoute({ POST: async (req) => void parseInput(Body, req.body) }, quiet);
    const result = await call(handler, "POST");
    expect(result.statusCode).toBe(400);
    expect(result.body).toEqual({
      error: { code: "VALIDATION_ERROR", message: expect.any(String), details: [expect.objectContaining({ path: "" })] },
    });
  });
});
