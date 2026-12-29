-- 29 Dec 2026: the dentist's morning summary (once per dentist and day) and the patient's invitation to review a
-- completed visit (once per visit, the day after).
ALTER TABLE "appointments" ADD COLUMN "reviewInviteSentAt" TIMESTAMP(3);

CREATE TABLE "dentist_day_summaries" (
    "dentistId" TEXT NOT NULL,
    "date" TEXT NOT NULL,
    "sentAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "dentist_day_summaries_pkey" PRIMARY KEY ("dentistId", "date"),
    CONSTRAINT "dentist_day_summaries_date_check" CHECK ("date" ~ '^\d{4}-\d{2}-\d{2}$')
);

ALTER TABLE "dentist_day_summaries" ADD CONSTRAINT "dentist_day_summaries_dentistId_fkey" FOREIGN KEY ("dentistId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
