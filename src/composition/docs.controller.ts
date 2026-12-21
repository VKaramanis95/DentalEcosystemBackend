import { readFile } from "node:fs/promises";
import path from "node:path";
import { apiDocsEnabled } from "@/platform/config/env";
import { NotFoundError } from "@/platform/errors/app.errors";
import { buildOpenApiDocument } from "@/composition/openapi";
import type { RouteHandler } from "@/platform/middleware/api-handler";

/**
 * API documentation (Swagger). Served only when API_DOCS_ENABLED allows it (default: not in production).
 * The Swagger UI files come from the swagger-ui-dist package, so the page works without any outside site.
 */

/** The only Swagger UI files that may be served, with their content types. */
const SWAGGER_ASSETS: Readonly<Record<string, string>> = {
  "swagger-ui.css": "text/css; charset=utf-8",
  "swagger-ui-bundle.js": "application/javascript; charset=utf-8",
};

const page = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Dental Ecosystem API – Swagger</title>
  <link rel="stylesheet" href="/api/docs/assets/swagger-ui.css" />
  <style>body { margin: 0; } .topbar { display: none; }</style>
</head>
<body>
  <div id="swagger-ui"></div>
  <script src="/api/docs/assets/swagger-ui-bundle.js"></script>
  <script>
    window.ui = SwaggerUIBundle({
      url: "/api/docs/openapi.json",
      dom_id: "#swagger-ui",
      withCredentials: true,
      persistAuthorization: true,
      displayRequestDuration: true,
      docExpansion: "list",
      tryItOutEnabled: true,
    });
  </script>
</body>
</html>`;

function assertDocsEnabled(): void {
  if (!apiDocsEnabled()) {
    throw new NotFoundError("Page");
  }
}

/** GET /api/docs – the Swagger page. */
export const getDocsPage: RouteHandler = async (_req, res) => {
  assertDocsEnabled();
  res.setHeader("Content-Type", "text/html; charset=utf-8");
  res.status(200).send(page);
};

/** GET /api/docs/openapi.json – the OpenAPI document the Swagger page reads. */
export const getOpenApiDocument: RouteHandler = async (_req, res) => {
  assertDocsEnabled();
  res.status(200).json(await buildOpenApiDocument());
};

/** GET /api/docs/assets/{file} – Swagger UI's own CSS and JavaScript (allow-listed files only). */
export const getDocsAsset: RouteHandler = async (req, res) => {
  assertDocsEnabled();
  const file = typeof req.query.file === "string" ? req.query.file : "";
  const contentType = SWAGGER_ASSETS[file];
  if (!contentType) {
    throw new NotFoundError("File");
  }
  const content = await readFile(path.join(process.cwd(), "node_modules", "swagger-ui-dist", file));
  res.setHeader("Content-Type", contentType);
  res.status(200).send(content);
};
