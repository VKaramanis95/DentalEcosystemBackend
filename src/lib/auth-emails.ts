import type { MailMessage } from "@/lib/mailer";

/**
 * Text of the authentication emails.
 * The wording and language (Greek/English) are placeholders until the content is approved.
 */

export function verificationEmail(to: string, name: string, url: string): MailMessage {
  return {
    to,
    subject: "Verify your email address",
    text: [
      `Hello ${name},`,
      "",
      "Please verify your email address to activate your Dental Ecosystem account:",
      url,
      "",
      "If you did not create this account, you can ignore this email.",
    ].join("\n"),
  };
}

export function resetPasswordEmail(to: string, name: string, url: string): MailMessage {
  return {
    to,
    subject: "Reset your password",
    text: [
      `Hello ${name},`,
      "",
      "Use this link to choose a new password:",
      url,
      "",
      "If you did not ask for a password reset, you can ignore this email. Your password will not change.",
    ].join("\n"),
  };
}
