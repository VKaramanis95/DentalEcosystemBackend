-- Weekly opening hours and services per address (22 Dec 2026).
CREATE TABLE "location_opening_hours" (
    "id" TEXT NOT NULL,
    "locationId" TEXT NOT NULL,
    "weekday" INTEGER NOT NULL,
    "slot" INTEGER NOT NULL,
    "opensAt" INTEGER NOT NULL,
    "closesAt" INTEGER NOT NULL,

    CONSTRAINT "location_opening_hours_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "location_opening_hours_weekday_check" CHECK ("weekday" BETWEEN 1 AND 7),
    CONSTRAINT "location_opening_hours_slot_check" CHECK ("slot" IN (0, 1)),
    CONSTRAINT "location_opening_hours_time_check" CHECK ("opensAt" >= 0 AND "closesAt" <= 1440 AND "opensAt" < "closesAt")
);

CREATE UNIQUE INDEX "location_opening_hours_locationId_weekday_slot_key" ON "location_opening_hours"("locationId", "weekday", "slot");

ALTER TABLE "location_opening_hours" ADD CONSTRAINT "location_opening_hours_locationId_fkey" FOREIGN KEY ("locationId") REFERENCES "locations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "location_services" (
    "id" TEXT NOT NULL,
    "locationId" TEXT NOT NULL,
    "code" TEXT,
    "customName" TEXT,
    "durationMinutes" INTEGER NOT NULL,
    "priceFromMinor" INTEGER,
    "currency" TEXT NOT NULL DEFAULT 'EUR',
    "position" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "location_services_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "location_services_name_check" CHECK (("code" IS NULL) <> ("customName" IS NULL)),
    CONSTRAINT "location_services_duration_check" CHECK ("durationMinutes" BETWEEN 5 AND 480),
    CONSTRAINT "location_services_price_check" CHECK ("priceFromMinor" IS NULL OR "priceFromMinor" >= 0)
);

CREATE INDEX "location_services_locationId_position_idx" ON "location_services"("locationId", "position");
CREATE INDEX "location_services_code_idx" ON "location_services"("code");

ALTER TABLE "location_services" ADD CONSTRAINT "location_services_locationId_fkey" FOREIGN KEY ("locationId") REFERENCES "locations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
