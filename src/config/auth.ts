import { betterAuth } from "better-auth";
import { prismaAdapter } from "better-auth/adapters/prisma";
import { APIError } from "better-auth/api";
import { bearer } from "better-auth/plugins/bearer";
import { AppError } from "@/errors/app.errors";
import { prisma } from "@/lib/db";
import { env } from "@/config/env";
import { logger } from "@/lib/logger";
import { mailer } from "@/lib/mailer";
import { metaFromHeaders } from "@/lib/request-meta";
import { resetPasswordEmail, verificationEmail } from "@/lib/auth-emails";
import { usersService } from "@/services";
import { ACCOUNT_TYPES, USER_STATUSES, VERIFICATION_STATUSES } from "@/models/user.model";

/**
 * Better Auth – sign-up, email verification, sign-in, sign-out, sessions, password reset.
 * Website: cookie session. Flutter: bearer token (`set-auth-token` response header → `Authorization: Bearer ...`).
 * Business rules live in the users module; the hooks below only call `usersService`.
 */

/** Turns our domain errors into Better Auth errors so its endpoints return the right status and code. */
function toAuthError(error: unknown): unknown {
  if (error instanceof AppError) {
    const status = error.status === 403 ? "FORBIDDEN" : error.status === 404 ? "NOT_FOUND" : "BAD_REQUEST";
    return new APIError(status, { code: error.code, message: error.message });
  }
  return error;
}

async function callUsersService<T>(work: () => Promise<T> | T): Promise<T> {
  try {
    return await work();
  } catch (error: unknown) {
    throw toAuthError(error);
  }
}

/** Emails are sent without blocking the response, so response time does not reveal whether an account exists. */
function sendInBackground(kind: string, send: () => Promise<void>): void {
  send().catch((error: unknown) => logger.error("auth.email_failed", { kind, error }));
}

/** Auth rate limits (requests per window, per IP). Values to be confirmed – see docs/modules/auth.md. */
const AUTH_RATE_LIMITS = {
  default: { window: 60, max: 100 },
  "/sign-in/email": { window: 60, max: 5 },
  "/sign-up/email": { window: 60, max: 3 },
  "/request-password-reset": { window: 300, max: 3 },
  "/send-verification-email": { window: 300, max: 3 },
} as const;

export const auth = betterAuth({
  appName: "Dental Ecosystem",
  baseURL: env.BETTER_AUTH_URL,
  basePath: "/api/auth",
  secret: env.BETTER_AUTH_SECRET,
  trustedOrigins: env.CORS_ORIGINS,
  database: prismaAdapter(prisma, { provider: "postgresql" }),

  // Profile changes, email changes and account deletion go through our own modules
  // (profiles, status lifecycle with closure/anonymization), never through Better Auth.
  disabledPaths: ["/update-user", "/change-email", "/delete-user"],

  user: {
    additionalFields: {
      // Required at sign-up by the create hook below; null only for staff accounts created by scripts/create-super-admin.ts.
      accountType: { type: [...ACCOUNT_TYPES], required: false, input: true },
      status: { type: [...USER_STATUSES], required: false, input: false, defaultValue: "PENDING" },
      verificationStatus: { type: [...VERIFICATION_STATUSES], required: false, input: false, defaultValue: "NOT_REQUIRED" },
      lastLoginAt: { type: "date", required: false, input: false },
    },
  },

  emailAndPassword: {
    enabled: true,
    // PENDING users (email not confirmed) may sign in with limited access – rule from the NestJS backend.
    requireEmailVerification: false,
    // Registering signs the user in straight away (as the NestJS /auth/register did).
    autoSignIn: true,
    minPasswordLength: 8,
    maxPasswordLength: 128,
    revokeSessionsOnPasswordReset: true,
    sendResetPassword: async ({ user, url }) => {
      sendInBackground("reset_password", () => mailer.send(resetPasswordEmail(user.email, user.name, url)));
    },
  },

  emailVerification: {
    sendOnSignUp: true,
    // Confirming the email moves PENDING -> ACTIVE (afterEmailVerification); the existing session keeps working.
    autoSignInAfterVerification: false,
    expiresIn: 60 * 60 * 24,
    sendVerificationEmail: async ({ user, url }) => {
      sendInBackground("verify_email", () => mailer.send(verificationEmail(user.email, user.name, url)));
    },
    afterEmailVerification: async (user, request) => {
      await callUsersService(() => usersService.onEmailVerified(user.id, metaFromHeaders(request?.headers)));
    },
  },

  databaseHooks: {
    user: {
      create: {
        // Validates the chosen account type and sets the server-owned fields.
        before: async (user) => {
          const initial = await callUsersService(() => usersService.initialStateForSignUp(user.accountType));
          return { data: { ...user, ...initial } };
        },
        after: async (user, context) => {
          await callUsersService(() =>
            usersService.recordSignUp(user.id, user.accountType, metaFromHeaders(context?.request?.headers)),
          );
        },
      },
    },
    session: {
      create: {
        // Only statuses allowed by the User model (PENDING, ACTIVE, RESTRICTED) get a session.
        before: async (session) => {
          await callUsersService(() => usersService.assertCanStartSession(session.userId));
        },
        after: async (session) => {
          await callUsersService(() =>
            usersService.onLogin(session.userId, { ipAddress: session.ipAddress, userAgent: session.userAgent }),
          );
        },
      },
    },
  },

  session: {
    expiresIn: 60 * 60 * 24 * 7,
    updateAge: 60 * 60 * 24,
  },

  rateLimit: {
    enabled: env.NODE_ENV !== "test",
    storage: "database",
    window: AUTH_RATE_LIMITS.default.window,
    max: AUTH_RATE_LIMITS.default.max,
    customRules: {
      "/sign-in/email": AUTH_RATE_LIMITS["/sign-in/email"],
      "/sign-up/email": AUTH_RATE_LIMITS["/sign-up/email"],
      "/request-password-reset": AUTH_RATE_LIMITS["/request-password-reset"],
      "/send-verification-email": AUTH_RATE_LIMITS["/send-verification-email"],
    },
  },

  advanced: {
    useSecureCookies: env.NODE_ENV === "production",
    // UUID ids, as in the NestJS backend (admin routes validate ids as UUIDs).
    database: { generateId: "uuid" },
  },

  plugins: [bearer()],
});

export type Auth = typeof auth;
