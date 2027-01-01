import { env } from "@/platform/config/env";
import { ServiceUnavailableError } from "@/platform/errors/app.errors";
import { logger } from "@/platform/utils/logger";

export interface MailMessage {
  to: string;
  subject: string;
  text: string;
}

export interface Mailer {
  send(message: MailMessage): Promise<void>;
}

/** The provider refused this email for good (e.g. a malformed address): sending it again will not help. */
export class MailRejectedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "MailRejectedError";
  }
}

/**
 * Development/test only: writes the email (including its link) to the server log so you can click it locally.
 * `env.ts` refuses to start production with this driver.
 */
class LogMailer implements Mailer {
  async send(message: MailMessage): Promise<void> {
    if (env.NODE_ENV === "production") {
      throw new ServiceUnavailableError("Email delivery is not configured.");
    }
    logger.info("mail.outgoing (development only – not delivered)", {
      from: env.MAIL_FROM,
      to: message.to,
      subject: message.subject,
      text: message.text,
    });
  }
}

/** "Dental Ecosystem <no-reply@example.gr>" → { name, email }; a bare address has no name. */
export function parseSender(value: string): { name?: string; email: string } {
  const match = /^\s*(.*?)\s*<\s*([^<>\s]+@[^<>\s]+)\s*>\s*$/.exec(value);
  if (match) return match[1] ? { name: match[1].replace(/^"|"$/g, ""), email: match[2]! } : { email: match[2]! };
  return { email: value.trim() };
}

const escapeHtml = (value: string) => value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** The plain text as simple HTML: line breaks kept and links clickable (the emails have no other formatting). */
export function textToHtml(text: string): string {
  const body = escapeHtml(text)
    .replace(/https?:\/\/[^\s<]+/g, (url) => `<a href="${url}">${url}</a>`)
    .replace(/\n/g, "<br>\n");
  return `<!DOCTYPE html><html><body style="font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.5;color:#1f2937">${body}</body></html>`;
}

type FetchLike = (url: string, init: { method: string; headers: Record<string, string>; body: string; signal: AbortSignal }) => Promise<{
  ok: boolean;
  status: number;
  text(): Promise<string>;
}>;

export interface BrevoOptions {
  apiKey: string;
  from: string;
  baseUrl?: string;
  fetch?: FetchLike;
  timeoutMs?: number;
}

/**
 * Brevo (https://www.brevo.com) transactional email API, 29 Dec 2026. The sender in MAIL_FROM must be a sender or
 * domain verified in the Brevo account. 400 (a refused recipient or message) → MailRejectedError; anything else that
 * fails (wrong key, limits, provider down) → a normal error, so it is tried again later.
 */
export class BrevoMailer implements Mailer {
  constructor(private readonly options: BrevoOptions) {}

  async send(message: MailMessage): Promise<void> {
    const fetcher = this.options.fetch ?? (fetch as unknown as FetchLike);
    const response = await fetcher(`${(this.options.baseUrl ?? "https://api.brevo.com/v3").replace(/\/$/, "")}/smtp/email`, {
      method: "POST",
      headers: { "api-key": this.options.apiKey, "content-type": "application/json", accept: "application/json" },
      body: JSON.stringify({
        sender: parseSender(this.options.from),
        to: [{ email: message.to }],
        subject: message.subject,
        textContent: message.text,
        htmlContent: textToHtml(message.text),
      }),
      signal: AbortSignal.timeout(this.options.timeoutMs ?? 10_000),
    });
    if (response.ok) return;
    const detail = (await response.text().catch(() => "")).slice(0, 300);
    if (response.status === 400) throw new MailRejectedError(`Brevo refused the email: ${detail}`);
    throw new Error(`Brevo answered ${response.status}: ${detail}`);
  }
}

function createMailer(): Mailer {
  switch (env.MAIL_DRIVER) {
    case "log":
      return new LogMailer();
    case "brevo":
      return new BrevoMailer({ apiKey: env.BREVO_API_KEY!, from: env.MAIL_FROM });
  }
}

export const mailer: Mailer = createMailer();
