import { betterAuth } from "better-auth";
import { prismaAdapter } from "better-auth/adapters/prisma";
import { APIError, createAuthMiddleware, isAPIError } from "better-auth/api";
import { bearer } from "better-auth/plugins/bearer";
import { openAPI } from "better-auth/plugins/open-api";
import { AppError } from "@/platform/errors/app.errors";
import { prisma } from "@/platform/database/db";
import { env } from "@/platform/config/env";
import { logger } from "@/platform/utils/logger";
import { mailer } from "@/platform/utils/mailer";
import { metaFromHeaders } from "@/platform/utils/request-meta";
import { authEmailLocale, resetPasswordEmail, verificationEmail } from "../lib/auth-emails";
import { usersService } from "../container";
import { ACCOUNT_TYPES, USER_STATUSES, VERIFICATION_STATUSES } from "../models/user.model";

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

/** How long a password-reset link stays valid. */
const RESET_PASSWORD_LINK_SECONDS = 60 * 60;

/** Auth rate limits (requests per window, per IP). Values to be confirmed – see docs/modules/identity/auth.md. */
const AUTH_RATE_LIMITS = {
  default: { window: 60, max: 100 },
  "/sign-in/email": { window: 60, max: 5 },
  "/sign-up/email": { window: 60, max: 3 },
  "/request-password-reset": { window: 300, max: 3 },
  "/reset-password": { window: 300, max: 10 },
  // Asks for the current password, so it is limited like sign-in.
  "/change-password": { window: 300, max: 5 },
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
  // The OpenAPI description is read in code for /api/docs, never through its own public URL.
  disabledPaths: ["/update-user", "/change-email", "/delete-user", "/open-api/generate-schema"],

  user: {
    additionalFields: {
      // Required at sign-up by the create hook below; null only for staff accounts created by scripts/create-super-admin.ts.
      accountType: { type: [...ACCOUNT_TYPES], required: false, input: true },
      // Required at sign-up by the create hook below; `name` is rebuilt from them.
      firstName: { type: "string", required: false, input: true },
      lastName: { type: "string", required: false, input: true },
      // The website's language at sign-up (29 Dec 2026): emails are written in it. Checked by the create hook.
      locale: { type: ["el", "en"], required: false, input: true, defaultValue: "el" },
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
    // The reset link works once and for 1 hour. Setting a new password ends every session of the user.
    resetPasswordTokenExpiresIn: RESET_PASSWORD_LINK_SECONDS,
    revokeSessionsOnPasswordReset: true,
    // The caller always gets the same answer; accounts that cannot sign in simply get no email.
    sendResetPassword: async ({ user, url }) => {
      sendInBackground("reset_password", async () => {
        if (!(await usersService.shouldSendPasswordReset(user.id))) {
          logger.info("auth.reset_password_skipped", { userId: user.id });
          return;
        }
        // In the language of the page the request came from, else the user's own (29 Dec 2026).
        const locale = authEmailLocale(url, (user as { locale?: unknown }).locale);
        await mailer.send(resetPasswordEmail(user.email, user.name, url, RESET_PASSWORD_LINK_SECONDS / 60, locale));
      });
    },
    // The password is already changed at this point, so an audit failure is logged instead of failing the request.
    onPasswordReset: async ({ user }, request) => {
      await usersService
        .onPasswordReset(user.id, metaFromHeaders(request?.headers))
        .catch((error: unknown) => logger.error("auth.password_reset_audit_failed", { userId: user.id, error }));
    },
  },

  emailVerification: {
    // Off while REQUIRE_EMAIL_VERIFICATION=false; the resend endpoint still works for anyone who wants to confirm.
    sendOnSignUp: env.REQUIRE_EMAIL_VERIFICATION === "true",
    // Confirming the email moves PENDING -> ACTIVE (afterEmailVerification); the existing session keeps working.
    autoSignInAfterVerification: false,
    expiresIn: 60 * 60 * 24,
    sendVerificationEmail: async ({ user, url }) => {
      const locale = authEmailLocale(url, (user as { locale?: unknown }).locale);
      sendInBackground("verify_email", () => mailer.send(verificationEmail(user.email, user.name, url, locale)));
    },
    afterEmailVerification: async (user, request) => {
      await callUsersService(() => usersService.onEmailVerified(user.id, metaFromHeaders(request?.headers)));
    },
  },

  databaseHooks: {
    user: {
      create: {
        // Validates account type, first and last name; sets `name` and the server-owned fields.
        before: async (user) => {
          const prepared = await callUsersService(() =>
            usersService.prepareSignUp({ accountType: user.accountType, firstName: user.firstName, lastName: user.lastName, locale: user.locale }),
          );
          return { data: { ...user, ...prepared } };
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
      "/reset-password": AUTH_RATE_LIMITS["/reset-password"],
      "/change-password": AUTH_RATE_LIMITS["/change-password"],
      "/send-verification-email": AUTH_RATE_LIMITS["/send-verification-email"],
    },
  },

  advanced: {
    useSecureCookies: env.NODE_ENV === "production",
    // UUID ids, as in the NestJS backend (admin routes validate ids as UUIDs).
    database: { generateId: "uuid" },
  },

  hooks: {
    // A successful password change (signed in, current password checked) is written to the audit log.
    // The password is already changed at this point, so an audit failure is logged instead of failing the request.
    after: createAuthMiddleware(async (ctx) => {
      if (ctx.path !== "/change-password") return;
      const returned = ctx.context.returned as { user?: { id?: unknown } } | undefined;
      if (!returned || isAPIError(returned) || typeof returned.user?.id !== "string") return;
      const userId = returned.user.id;
      await usersService
        .onPasswordChanged(userId, metaFromHeaders(ctx.headers))
        .catch((error: unknown) => logger.error("auth.password_changed_audit_failed", { userId, error }));
    }),
  },

  plugins: [bearer(), openAPI({ disableDefaultReference: true })],
});

export type Auth = typeof auth;
