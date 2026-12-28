-- Dentist days off (28 Dec 2026): no patient bookings in that time, at one address or at all of them.

CREATE TABLE "dentist_time_off" (
    "id" TEXT NOT NULL,
    "dentistId" TEXT NOT NULL,
    "locationId" TEXT,
    "startsAt" TIMESTAMP(3) NOT NULL,
    "endsAt" TIMESTAMP(3) NOT NULL,
    "timezone" TEXT NOT NULL,
    "note" TEXT NOT NULL DEFAULT '',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "dentist_time_off_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "dentist_time_off_time_check" CHECK ("startsAt" < "endsAt"),
    CONSTRAINT "dentist_time_off_length_check" CHECK ("endsAt" - "startsAt" <= INTERVAL '367 days'),
    CONSTRAINT "dentist_time_off_note_check" CHECK (char_length("note") <= 200)
);

CREATE INDEX "dentist_time_off_dentistId_endsAt_idx" ON "dentist_time_off"("dentistId", "endsAt");
CREATE INDEX "dentist_time_off_locationId_idx" ON "dentist_time_off"("locationId");

ALTER TABLE "dentist_time_off" ADD CONSTRAINT "dentist_time_off_dentistId_fkey" FOREIGN KEY ("dentistId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "dentist_time_off" ADD CONSTRAINT "dentist_time_off_locationId_fkey" FOREIGN KEY ("locationId") REFERENCES "locations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
