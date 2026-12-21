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

function createMailer(): Mailer {
  switch (env.MAIL_DRIVER) {
    case "log":
      return new LogMailer();
  }
}

export const mailer: Mailer = createMailer();
