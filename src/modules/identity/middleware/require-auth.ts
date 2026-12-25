import type { NextApiRequest } from "next";
import { fromNodeHeaders } from "better-auth/node";
import { auth } from "../config/auth";
import { UnauthorizedError } from "@/platform/errors/app.errors";
import { LimitedAccessError, UserCannotSignInError, UserNotFoundError } from "../errors/users.errors";
import type { User } from "../models/user.model";
import { usersService } from "../container";

/** The Better Auth session behind a request. Works for cookie sessions (website) and bearer tokens (Flutter). */
export interface AuthSession {
  userId: string;
  sessionId: string;
  expiresAt: Date;
}

/** The authenticated caller: the session plus the user loaded fresh from the database. */
export interface AuthContext {
  session: AuthSession;
  user: User;
}

export interface RequireAuthOptions {
  /** Let PENDING and RESTRICTED users through (e.g. /me). Everything else requires an ACTIVE account. */
  allowLimitedAccess?: boolean;
}

export async function getSession(req: NextApiRequest): Promise<AuthSession | null> {
  const result = await auth.api.getSession({ headers: fromNodeHeaders(req.headers) });
  if (!result) return null;
  return { userId: result.user.id, sessionId: result.session.id, expiresAt: result.session.expiresAt };
}

/**
 * Every protected controller calls this first.
 * - 401 when there is no valid session, or the user may no longer sign in (suspended, closed, deleted…).
 * - 403 when a PENDING/RESTRICTED user calls an endpoint that does not allow limited access.
 * The user is reloaded on every request, so suspensions and role changes apply at once.
 */
export async function requireAuth(req: NextApiRequest, options: RequireAuthOptions = {}): Promise<AuthContext> {
  const session = await getSession(req);
  if (!session) {
    throw new UnauthorizedError();
  }

  let user: User;
  try {
    user = await usersService.loadSignedInUser(session.userId);
  } catch (error: unknown) {
    if (error instanceof UserCannotSignInError || error instanceof UserNotFoundError) {
      throw new UnauthorizedError("Account is not active.");
    }
    throw error;
  }

  if (user.hasLimitedAccess() && !options.allowLimitedAccess) {
    throw new LimitedAccessError(user.status);
  }
  return { session, user };
}

/**
 * For public pages that show more to signed-in visitors (e.g. prices in "Find a dentist"):
 * the signed-in user with full access, or null for anyone else. Never throws for a missing or ended session.
 */
export async function optionalAuth(req: NextApiRequest): Promise<User | null> {
  try {
    return (await requireAuth(req)).user;
  } catch (error: unknown) {
    if (error instanceof UnauthorizedError || error instanceof LimitedAccessError) return null;
    throw error;
  }
}
