import { toNodeHandler } from "better-auth/node";
import { auth } from "@/config/auth";

/**
 * Better Auth endpoints under /api/auth/* (sign-up, sign-in, sign-out, verify-email, sessions, password reset).
 * See docs/modules/auth.md for the full list. Better Auth reads the raw body itself.
 */
export const config = { api: { bodyParser: false } };

export default toNodeHandler(auth.handler);
