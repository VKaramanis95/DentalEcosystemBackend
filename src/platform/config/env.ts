import { z } from "zod";

/**
 * All environment variables, validated once at startup.
 * Read configuration only through `env` – never through `process.env` elsewhere.
 */
const commaSeparatedList = z
  .string()
  .default("")
  .transform((value) =>
    value
      .split(",")
      .map((item) => item.trim())
      .filter((item) => item.length > 0),
  );

const EnvSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  DATABASE_URL: z
    .string()
    .min(1, "DATABASE_URL is required")
    .refine((value) => value.startsWith("postgres://") || value.startsWith("postgresql://"), {
      message: "DATABASE_URL must be a PostgreSQL connection string",
    }),
  /** Browser origins allowed to call the API with cookies (the website). Also Better Auth's trusted origins. */
  CORS_ORIGINS: commaSeparatedList,
  LOG_LEVEL: z.enum(["debug", "info", "warn", "error"]).default("info"),

  /** At least 32 random characters, e.g. `openssl rand -base64 32`. Different per environment. */
  BETTER_AUTH_SECRET: z.string().min(32, "BETTER_AUTH_SECRET must be at least 32 characters"),
  /** Public URL of this API (no trailing slash), e.g. http://localhost:4000 or https://api.example.gr */
  BETTER_AUTH_URL: z.url("BETTER_AUTH_URL must be a URL"),

  /**
   * How emails are sent. `log` writes them to the server log and is allowed only in development and test.
   * `brevo` (29 Dec 2026) sends them through Brevo's API with BREVO_API_KEY; MAIL_FROM must be a sender or domain
   * verified in the Brevo account.
   */
  MAIL_DRIVER: z.enum(["log", "brevo"]).default("log"),
  MAIL_FROM: z.string().default("Dental Ecosystem <no-reply@localhost>"),
  /** Brevo → SMTP & API → API keys. Needed when MAIL_DRIVER=brevo. */
  BREVO_API_KEY: z.string().min(20).optional(),
  /** Public URL of the website, for links in emails (no trailing slash). */
  WEBSITE_URL: z.url().default("http://localhost:3000"),
  /**
   * "true": `npm run notifications:send-emails` sends the waiting notification emails through MAIL_DRIVER.
   * "false" (default until an email provider is chosen): notifications stay in the bell; emails wait in the outbox.
   */
  NOTIFICATION_EMAILS: z.enum(["true", "false"]).default("false"),

  /**
   * Finding addresses on the map for "Find a dentist": `nominatim` (OpenStreetMap) or `off`.
   * Default: off in test, nominatim otherwise. Owners can always place the point by hand.
   */
  GEOCODER: z.enum(["nominatim", "off"]).optional(),
  GEOCODER_URL: z.url().default("https://nominatim.openstreetmap.org"),
  /** Contact (email or website) sent to the geocoder, as its usage policy asks. Default: WEBSITE_URL. */
  GEOCODER_CONTACT: z.string().max(200).optional(),

  /**
   * "true": new accounts start PENDING (limited access) and get a confirmation email; the link makes them ACTIVE.
   * "false" (default for now): new accounts start ACTIVE with full access and no confirmation email is sent.
   */
  REQUIRE_EMAIL_VERIFICATION: z.enum(["true", "false"]).default("false"),

  /**
   * Secret for the scheduled-job endpoints (/api/v1/jobs/*), sent as `Authorization: Bearer <CRON_SECRET>` (what Vercel
   * Cron sends by itself). At least 32 characters. Not set: the endpoints answer 503 and only `npm run jobs:run` works.
   */
  CRON_SECRET: z.string().min(32).optional(),

  /** Swagger page at /api/docs. Default: on in development and test, off in production. Set "true" or "false" to override. */
  API_DOCS_ENABLED: z.enum(["true", "false"]).optional(),
}).superRefine((value, ctx) => {
  if (value.NODE_ENV === "production" && value.MAIL_DRIVER === "log") {
    ctx.addIssue({
      code: "custom",
      path: ["MAIL_DRIVER"],
      message: "The `log` mail driver is not allowed in production. Configure a real email provider.",
    });
  }
  if (value.MAIL_DRIVER === "brevo" && !value.BREVO_API_KEY) {
    ctx.addIssue({ code: "custom", path: ["BREVO_API_KEY"], message: "BREVO_API_KEY is required when MAIL_DRIVER=brevo." });
  }
  if (value.MAIL_DRIVER === "brevo" && !/<?[^\s<>@]+@[^\s<>@]+\.[^\s<>@]+>?\s*$/.test(value.MAIL_FROM)) {
    ctx.addIssue({ code: "custom", path: ["MAIL_FROM"], message: "MAIL_FROM must hold the sender address verified in Brevo, e.g. Dental Ecosystem <no-reply@example.gr>." });
  }
  if (value.NODE_ENV === "production" && !value.BETTER_AUTH_URL.startsWith("https://")) {
    ctx.addIssue({ code: "custom", path: ["BETTER_AUTH_URL"], message: "BETTER_AUTH_URL must use https in production." });
  }
});

export type Env = z.infer<typeof EnvSchema>;

export function parseEnv(source: Record<string, string | undefined>): Env {
  // An empty line in .env (e.g. `GEOCODER=`) means "not set": the default applies.
  const values = Object.fromEntries(Object.entries(source).map(([key, value]) => [key, value?.trim() === "" ? undefined : value]));
  const result = EnvSchema.safeParse(values);
  if (!result.success) {
    const problems = result.error.issues
      .map((issue) => `  - ${issue.path.join(".") || "(root)"}: ${issue.message}`)
      .join("\n");
    throw new Error(`Invalid environment configuration:\n${problems}`);
  }
  return result.data;
}

export const env: Env = parseEnv(process.env);

/** Whether the Swagger page (/api/docs) is served. */
export function apiDocsEnabled(config: Pick<Env, "API_DOCS_ENABLED" | "NODE_ENV"> = env): boolean {
  if (config.API_DOCS_ENABLED !== undefined) return config.API_DOCS_ENABLED === "true";
  return config.NODE_ENV !== "production";
}
