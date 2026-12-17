import type { NextRequest, NextResponse } from "next/server";
import { cors } from "@/middleware/cors";

/**
 * Next.js requires this file at the project root. It only applies CORS (src/middleware/cors.ts).
 * Authentication is checked in each controller with `requireAuth` (src/middleware/require-auth.ts).
 */
export function proxy(request: NextRequest): NextResponse {
  return cors(request);
}

export const config = {
  matcher: "/api/:path*",
};
