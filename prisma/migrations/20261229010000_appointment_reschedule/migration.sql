-- The patient moves a visit to another free time (29 Dec 2026): at most twice per visit.
ALTER TABLE "appointments" ADD COLUMN "rescheduleCount" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "appointments" ADD COLUMN "rescheduledAt" TIMESTAMP(3);
ALTER TABLE "appointments" ADD CONSTRAINT "appointments_reschedule_count_check" CHECK ("rescheduleCount" BETWEEN 0 AND 2);
