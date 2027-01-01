# Email (29 Dec 2026)

The platform sends two kinds of email, both through `src/platform/utils/mailer.ts`:

- **Account emails** (Better Auth): confirm your email after sign-up, and reset your password. Sent at once.
- **Notification emails**: the important notifications (appointments, reminders, reviews, rentals, checks). With
  `NOTIFICATION_EMAILS=true` they go out about a second after the change (30 Dec 2026). Anything that could not be sent
  then (provider down) waits in the outbox for `POST /api/v1/jobs/notification-emails` (also in `/api/v1/jobs/run`).
  Each email is claimed in the database before it is sent (`emailClaimedAt`), so it never goes out twice.

Each email is written in the reader's language (`users.locale`: `el` or `en`). The website saves it at sign-up, at
sign-in and when the user switches language. Account emails use the language of the page the request came from.

## Drivers

| `MAIL_DRIVER` | What happens |
| --- | --- |
| `log` (default) | The email is written to the server log (development only; production refuses to start). |
| `brevo` | Sent through Brevo's API (`BREVO_API_KEY`). |

## Setting up Brevo

1. Create a Brevo account (the free plan sends up to 300 emails a day).
2. **Senders, Domains & Dedicated IPs → Domains**: add the domain (e.g. `dentalecosystem.gr`) and add the DNS records
   Brevo shows (DKIM, DMARC) at the domain's DNS. Until the domain is verified, a single verified sender address works
   for testing (**Senders → Add a sender**).
3. **SMTP & API → API keys → Generate a new API key**. Keep it only in `.env` (never in git or chat).
4. `.env`:

   ```
   MAIL_DRIVER=brevo
   BREVO_API_KEY=<the key>
   MAIL_FROM=Dental Ecosystem <no-reply@your-domain.gr>
   WEBSITE_URL=http://localhost:3000
   NOTIFICATION_EMAILS=true
   REQUIRE_EMAIL_VERIFICATION=true
   ```

   `REQUIRE_EMAIL_VERIFICATION=true`: new accounts start with limited access until they confirm their email.

5. Restart the API. Test: "Forgot password" on the website with your own address, then a booking (the emails to the
   patient and the dentist arrive within seconds).

A refused email (e.g. a malformed address, Brevo answers 400) is logged as `notifications.email_refused` and not tried
again; a wrong key, a daily limit or an outage is logged as `notifications.email_failed` and tried again on the next run.
