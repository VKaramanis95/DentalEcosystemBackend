# Scheduled jobs (29 Dec 2026)

Work that must happen on its own, every 5 minutes. Each job does only what is due and never twice, so it is safe to
run as often as you like (also twice at once). The code is in `src/composition/jobs/` (it spans several modules).

| Job | What it does |
| --- | --- |
| `reminders` | Patients' reminders 24 hours and 2 hours before a confirmed visit |
| `day-summaries` | From 07:00 Greek time, each dentist's summary of the day's visits |
| `review-invites` | From 10:00 the day after a completed visit, "How was your appointment?" (last 7 days) |
| `erase-accounts` | Personal data of accounts closed 30 days ago |
| `notification-emails` | The waiting notification emails (only with `NOTIFICATION_EMAILS=true`) |

## Two ways to run them (same code)

**Endpoints** (a scheduler that calls a URL, e.g. Vercel Cron):

- `GET` or `POST /api/v1/jobs/run`: all jobs, in the order above.
- `GET` or `POST /api/v1/jobs/{job}`: one job (`/api/v1/jobs/reminders`, …).
- Header `Authorization: Bearer <CRON_SECRET>`. Vercel Cron sends it by itself when the project has a `CRON_SECRET`
  variable. Without `CRON_SECRET` in `.env` the endpoints answer 503; a wrong secret gets 401.
- Answer: `{ data: [{ job, ok, count, note? }] }`, 200 even if one job failed (`ok: false`, details in the log).
- Testing: `?now=2027-01-12T07:05:00+02:00` runs as if it were then (refused in production).

```
curl -H "Authorization: Bearer <CRON_SECRET>" "http://localhost:4000/api/v1/jobs/run"
```

**Command** (cron or Task Scheduler on your own server):

```
npm run jobs:run                                      # all
npm run jobs:run -- --job day-summaries               # one
npm run jobs:run -- --now 2027-01-12T07:05:00+02:00   # testing
```

Cron line (Linux): `*/5 * * * * cd /var/www/dental-api && npm run jobs:run >> /var/log/dental-jobs.log 2>&1`

## .env

`CRON_SECRET`: at least 32 random characters (e.g. `openssl rand -hex 32`). Needed only for the endpoints.

Note for Vercel: cron jobs every 5 minutes need a paid plan; on the free plan they run at most once a day, which is too
rarely for reminders. A free alternative is an external scheduler that calls the URL every 5 minutes.
