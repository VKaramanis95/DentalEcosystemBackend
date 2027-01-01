import { describe, expect, it } from "vitest";
import { BrevoMailer, MailRejectedError, parseSender, textToHtml } from "@/platform/utils/mailer";
import { localeFromUrl } from "@/platform/i18n/locale";
import { authEmailLocale, resetPasswordEmail, verificationEmail } from "@/modules/identity/lib/auth-emails";

function fakeFetch(status: number, body = "") {
  const calls: { url: string; headers: Record<string, string>; body: Record<string, unknown> }[] = [];
  const fetch = async (url: string, init: { headers: Record<string, string>; body: string }) => {
    calls.push({ url, headers: init.headers, body: JSON.parse(init.body) });
    return { ok: status < 300, status, text: async () => body };
  };
  return { fetch, calls };
}

describe("Brevo mailer (29 Dec 2026)", () => {
  it("sends the text and a simple HTML version from the verified sender", async () => {
    const { fetch, calls } = fakeFetch(201, '{"messageId":"x"}');
    const mailer = new BrevoMailer({ apiKey: "test-key-1234567890-abcdef", from: "Dental Ecosystem <no-reply@dental.gr>", fetch });
    await mailer.send({ to: "maria@test.gr", subject: "Θέμα", text: "Γεια σας,\nhttps://dental.gr/x?a=1&b=2" });
    expect(calls[0]!.url).toBe("https://api.brevo.com/v3/smtp/email");
    expect(calls[0]!.headers["api-key"]).toBe("test-key-1234567890-abcdef");
    expect(calls[0]!.body).toMatchObject({ sender: { name: "Dental Ecosystem", email: "no-reply@dental.gr" }, to: [{ email: "maria@test.gr" }], subject: "Θέμα" });
    expect(calls[0]!.body.htmlContent).toContain('<a href="https://dental.gr/x?a=1&amp;b=2">');
  });

  it("tells a refused email from a passing failure", async () => {
    const refused = new BrevoMailer({ apiKey: "k".repeat(30), from: "a@b.gr", fetch: fakeFetch(400, "invalid email").fetch });
    await expect(refused.send({ to: "x", subject: "s", text: "t" })).rejects.toBeInstanceOf(MailRejectedError);
    const down = new BrevoMailer({ apiKey: "k".repeat(30), from: "a@b.gr", fetch: fakeFetch(503).fetch });
    await expect(down.send({ to: "x@y.gr", subject: "s", text: "t" })).rejects.not.toBeInstanceOf(MailRejectedError);
  });

  it("reads the sender and escapes the HTML", () => {
    expect(parseSender("Dental Ecosystem <no-reply@dental.gr>")).toEqual({ name: "Dental Ecosystem", email: "no-reply@dental.gr" });
    expect(parseSender("no-reply@dental.gr")).toEqual({ email: "no-reply@dental.gr" });
    expect(textToHtml("<b>")).toContain("&lt;b&gt;");
  });
});

describe("the language of auth emails", () => {
  it("follows the page the request came from, else the user's language", () => {
    expect(localeFromUrl("https://site.gr/gr/en/reset-password")).toBe("en");
    expect(localeFromUrl("/gr/el/email-verified?x=1")).toBe("el");
    expect(localeFromUrl("https://site.gr/other")).toBeNull();
    const link = (page: string) => `https://api.site.gr/api/auth/reset-password/tok?callbackURL=${encodeURIComponent(page)}`;
    expect(authEmailLocale(link("https://site.gr/gr/en/reset-password"), "el")).toBe("en");
    expect(authEmailLocale(link("https://site.gr/x"), "en")).toBe("en");
    expect(authEmailLocale("not a url", undefined)).toBe("el");
  });

  it("writes Greek and English emails", () => {
    expect(verificationEmail("a@b.gr", "Μαρία", "https://l", "el")).toMatchObject({ subject: "Επιβεβαιώστε το email σας" });
    expect(verificationEmail("a@b.gr", "Μαρία", "https://l", "en").text).toContain("Hello Maria,");
    expect(resetPasswordEmail("a@b.gr", "Μαρία", "https://l", 60, "el").text).toContain("λήγει σε 60 λεπτά");
    expect(resetPasswordEmail("a@b.gr", "Μαρία", "https://l", 60, "en").subject).toBe("Reset your password");
  });
});
