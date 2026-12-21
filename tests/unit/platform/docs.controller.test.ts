import { afterEach, describe, expect, it, vi } from "vitest";
import { NotFoundError } from "@/platform/errors/app.errors";
import { fakeRequest, testContext } from "../../helpers/http";

let docsEnabled = true;
vi.mock("@/platform/config/env", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/platform/config/env")>();
  return { ...original, apiDocsEnabled: () => docsEnabled };
});

const { getDocsAsset, getDocsPage } = await import("@/composition/docs.controller");

function response() {
  const result: { status?: number; body?: unknown; headers: Record<string, string> } = { headers: {} };
  const res = {
    setHeader(name: string, value: string) {
      result.headers[name.toLowerCase()] = value;
      return res;
    },
    status(code: number) {
      result.status = code;
      return res;
    },
    send(body: unknown) {
      result.body = body;
      return res;
    },
  };
  return { res: res as never, result };
}

describe("docs.controller", () => {
  afterEach(() => {
    docsEnabled = true;
  });

  it("serves the Swagger page using local assets only", async () => {
    const { res, result } = response();
    await getDocsPage(fakeRequest(), res, testContext);
    expect(result.status).toBe(200);
    expect(result.headers["content-type"]).toContain("text/html");
    expect(String(result.body)).toContain("/api/docs/assets/swagger-ui-bundle.js");
    expect(String(result.body)).not.toMatch(/https?:\/\//);
  });

  it("returns 404 when docs are disabled (default in production)", async () => {
    docsEnabled = false;
    await expect(getDocsPage(fakeRequest(), response().res, testContext)).rejects.toBeInstanceOf(NotFoundError);
  });

  it("serves only allow-listed Swagger files", async () => {
    const { res, result } = response();
    await getDocsAsset(fakeRequest({ query: { file: "swagger-ui.css" } }), res, testContext);
    expect(result.status).toBe(200);
    for (const file of ["package.json", "../../.env", "swagger-ui.js"]) {
      await expect(getDocsAsset(fakeRequest({ query: { file } }), response().res, testContext)).rejects.toBeInstanceOf(NotFoundError);
    }
  });
});
