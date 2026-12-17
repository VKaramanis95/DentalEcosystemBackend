import { NextResponse, type NextRequest } from "next/server";

/**
 * CORS for the API. The website runs on another origin, so browsers need these headers;
 * the Flutter app is not affected by CORS.
 * Authorization is NOT done here – every protected route checks the session itself (AGENTS.md section 4).
 */
const allowedOrigins = new Set(
  (process.env.CORS_ORIGINS ?? "")
    .split(",")
    .map((origin) => origin.trim())
    .filter((origin) => origin.length > 0),
);

const ALLOWED_METHODS = "GET, POST, PUT, PATCH, DELETE, OPTIONS";
const ALLOWED_HEADERS = "Content-Type, Authorization";
// Lets the website read the bearer token header if it ever needs it; Flutter reads it directly.
const EXPOSED_HEADERS = "set-auth-token, X-Request-Id, Retry-After";

function applyCors(response: NextResponse, origin: string): NextResponse {
  response.headers.set("Access-Control-Allow-Origin", origin);
  response.headers.set("Access-Control-Allow-Credentials", "true");
  response.headers.set("Access-Control-Expose-Headers", EXPOSED_HEADERS);
  response.headers.append("Vary", "Origin");
  return response;
}

export function cors(request: NextRequest): NextResponse {
  const origin = request.headers.get("origin");
  const isAllowed = origin !== null && allowedOrigins.has(origin);

  if (request.method === "OPTIONS") {
    if (!isAllowed) {
      return new NextResponse(null, { status: 403 });
    }
    const preflight = new NextResponse(null, { status: 204 });
    preflight.headers.set("Access-Control-Allow-Methods", ALLOWED_METHODS);
    preflight.headers.set("Access-Control-Allow-Headers", ALLOWED_HEADERS);
    preflight.headers.set("Access-Control-Max-Age", "600");
    return applyCors(preflight, origin);
  }

  const response = NextResponse.next();
  return isAllowed ? applyCors(response, origin) : response;
}

