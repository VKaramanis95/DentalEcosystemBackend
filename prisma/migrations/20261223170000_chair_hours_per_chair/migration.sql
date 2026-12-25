-- Each chair has its own hours for rent again (23 Dec 2026), set in the chair form; the address's opening hours
-- are only for the dentist's own patients.
CREATE TABLE "chair_hours" (
    "id" TEXT NOT NULL,
    "resourceId" TEXT NOT NULL,
    "weekday" INTEGER NOT NULL,
    "slot" INTEGER NOT NULL,
    "opensAt" INTEGER NOT NULL,
    "closesAt" INTEGER NOT NULL,

    CONSTRAINT "chair_hours_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "chair_hours_weekday_check" CHECK ("weekday" BETWEEN 1 AND 7),
    CONSTRAINT "chair_hours_slot_check" CHECK ("slot" IN (0, 1)),
    CONSTRAINT "chair_hours_time_check" CHECK ("opensAt" >= 0 AND "closesAt" <= 1440 AND "opensAt" < "closesAt")
);

CREATE UNIQUE INDEX "chair_hours_resourceId_weekday_slot_key" ON "chair_hours"("resourceId", "weekday", "slot");

ALTER TABLE "chair_hours" ADD CONSTRAINT "chair_hours_resourceId_fkey" FOREIGN KEY ("resourceId") REFERENCES "chair_resources"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Each existing chair starts with the rental hours of its address, so nothing in use changes.
INSERT INTO "chair_hours" ("id", "resourceId", "weekday", "slot", "opensAt", "closesAt")
SELECT gen_random_uuid()::text, c."id", h."weekday", h."slot", h."opensAt", h."closesAt"
FROM "chair_resources" c
JOIN "location_opening_hours" h ON h."locationId" = c."locationId" AND h."kind" = 'RENTAL';

-- The address keeps one schedule: the patient hours.
DELETE FROM "location_opening_hours" WHERE "kind" = 'RENTAL';
DROP INDEX IF EXISTS "location_opening_hours_locationId_kind_weekday_slot_key";
ALTER TABLE "location_opening_hours" DROP COLUMN "kind";
DROP TYPE "LocationHoursKind";
CREATE UNIQUE INDEX "location_opening_hours_locationId_weekday_slot_key" ON "location_opening_hours"("locationId", "weekday", "slot");
