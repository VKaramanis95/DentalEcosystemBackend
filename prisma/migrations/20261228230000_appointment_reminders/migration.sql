-- Appointment reminders (28 Dec 2026): 24 hours and 2 hours before, each sent once.

ALTER TABLE "appointments" ADD COLUMN "reminderDaySentAt" TIMESTAMP(3);
ALTER TABLE "appointments" ADD COLUMN "reminderHoursSentAt" TIMESTAMP(3);

CREATE INDEX "appointments_status_startsAt_idx" ON "appointments"("status", "startsAt");
