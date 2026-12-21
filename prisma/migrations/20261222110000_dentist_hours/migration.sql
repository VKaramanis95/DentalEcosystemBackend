-- Each dentist's weekly hours at an address, inside its opening hours (22 Dec 2026).
CREATE TABLE "dentist_hours" (
    "id" TEXT NOT NULL,
    "locationId" TEXT NOT NULL,
    "dentistId" TEXT NOT NULL,
    "weekday" INTEGER NOT NULL,
    "slot" INTEGER NOT NULL,
    "opensAt" INTEGER NOT NULL,
    "closesAt" INTEGER NOT NULL,

    CONSTRAINT "dentist_hours_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "dentist_hours_weekday_check" CHECK ("weekday" BETWEEN 1 AND 7),
    CONSTRAINT "dentist_hours_slot_check" CHECK ("slot" IN (0, 1)),
    CONSTRAINT "dentist_hours_time_check" CHECK ("opensAt" >= 0 AND "closesAt" <= 1440 AND "opensAt" < "closesAt")
);

CREATE UNIQUE INDEX "dentist_hours_locationId_dentistId_weekday_slot_key" ON "dentist_hours"("locationId", "dentistId", "weekday", "slot");
CREATE INDEX "dentist_hours_dentistId_idx" ON "dentist_hours"("dentistId");

ALTER TABLE "dentist_hours" ADD CONSTRAINT "dentist_hours_locationId_fkey" FOREIGN KEY ("locationId") REFERENCES "locations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "dentist_hours" ADD CONSTRAINT "dentist_hours_dentistId_fkey" FOREIGN KEY ("dentistId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
