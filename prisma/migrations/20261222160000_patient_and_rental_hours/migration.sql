-- Two schedules per address: hours for the dentist's own patients and hours for chair rentals.
CREATE TYPE "LocationHoursKind" AS ENUM ('PATIENTS', 'RENTAL');

ALTER TABLE "location_opening_hours" ADD COLUMN "kind" "LocationHoursKind" NOT NULL DEFAULT 'PATIENTS';

-- The unique key now includes the kind.
DROP INDEX IF EXISTS "location_opening_hours_locationId_weekday_slot_key";
CREATE UNIQUE INDEX "location_opening_hours_locationId_kind_weekday_slot_key" ON "location_opening_hours"("locationId", "kind", "weekday", "slot");

-- Until now the one schedule also served chair rentals: start the rental hours as a copy, so nothing in use changes.
INSERT INTO "location_opening_hours" ("id", "locationId", "kind", "weekday", "slot", "opensAt", "closesAt")
SELECT gen_random_uuid()::text, "locationId", 'RENTAL', "weekday", "slot", "opensAt", "closesAt"
FROM "location_opening_hours" WHERE "kind" = 'PATIENTS';
