import type { NextRequest, NextResponse } from "next/server";
import { cors } from "@/platform/middleware/cors";

/**
 * Next.js requires this file at the project root. It only applies CORS (src/platform/middleware/cors.ts).
 * Authentication is checked in each controller with `requireAuth` (src/modules/identity/middleware/require-auth.ts).
 */
export function proxy(request: NextRequest): NextResponse {
  return cors(request);
}

export const config = {
  matcher: "/api/:path*",
};
