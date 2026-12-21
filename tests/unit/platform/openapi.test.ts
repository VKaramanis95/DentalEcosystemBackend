import { readdirSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { V1_PATHS, buildOpenApiDocument } from "@/composition/openapi";

/** Turns pages/api/v1/users/[id]/status.ts into /api/v1/users/{id}/status. */
function routesIn(dir: string, base = "/api/v1"): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) return routesIn(full, `${base}/${name.replace(/^\[(.+)\]$/, "{$1}")}`);
    const segment = name.replace(/\.ts$/, "").replace(/^\[(.+)\]$/, "{$1}");
    return [segment === "index" ? base : `${base}/${segment}`];
  });
}

describe("OpenAPI document (Swagger at /api/docs)", () => {
  it("documents every route file in pages/api/v1 and nothing else", () => {
    const routes = routesIn(path.join(process.cwd(), "pages", "api", "v1")).sort();
    expect(Object.keys(V1_PATHS).sort()).toEqual(routes);
  });

  it("includes the Better Auth endpoints the project uses and leaves the others out", async () => {
    const doc = (await buildOpenApiDocument()) as { paths: Record<string, Record<string, unknown>> };
    const paths = Object.keys(doc.paths);
    expect(paths).toEqual(expect.arrayContaining(["/api/auth/sign-up/email", "/api/auth/sign-in/email", "/api/auth/sign-out"]));
    expect(paths).not.toContain("/api/auth/sign-in/social");
    expect(paths).not.toContain("/api/auth/update-user");
    expect(Object.keys(doc.paths["/api/auth/get-session"] ?? {})).toEqual(["get"]);
  });

  it("marks accountType as required at sign-up with the five account types", async () => {
    const doc = (await buildOpenApiDocument()) as { paths: Record<string, { post?: { requestBody?: { content: Record<string, { schema: { properties: Record<string, { enum?: string[] }>; required: string[] } }> } } }> };
    const schema = doc.paths["/api/auth/sign-up/email"]?.post?.requestBody?.content["application/json"]?.schema;
    expect(schema?.required).toEqual(expect.arrayContaining(["accountType", "firstName", "lastName"]));
    expect(schema?.properties.accountType?.enum).toEqual(["PATIENT", "DENTIST", "DENTAL_TECHNICIAN", "DENTAL_SERVICES", "DENTAL_BUSINESS"]);
  });

  it("has every $ref pointing at a defined schema", async () => {
    const doc = (await buildOpenApiDocument()) as { components: { schemas: Record<string, unknown> } };
    const refs = [...JSON.stringify(doc).matchAll(/"\$ref":"#\/components\/schemas\/([^"]+)"/g)].map((match) => match[1]);
    for (const ref of new Set(refs)) {
      expect(doc.components.schemas, `missing schema ${ref}`).toHaveProperty(ref as string);
    }
  });
});
