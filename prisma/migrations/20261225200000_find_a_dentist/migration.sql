-- Find a dentist (25 Dec 2026): a map point per address and who sees each service's price.

CREATE TYPE "LocationPinSource" AS ENUM ('AUTO', 'OWNER');
CREATE TYPE "ServicePriceVisibility" AS ENUM ('PUBLIC', 'SIGNED_IN', 'HIDDEN');

ALTER TABLE "locations"
  ADD COLUMN "latitude" DOUBLE PRECISION,
  ADD COLUMN "longitude" DOUBLE PRECISION,
  ADD COLUMN "pinSource" "LocationPinSource",
  -- Both coordinates and their source are set together, or none of them.
  ADD CONSTRAINT "locations_pin_complete" CHECK (
    ("latitude" IS NULL AND "longitude" IS NULL AND "pinSource" IS NULL)
    OR ("latitude" IS NOT NULL AND "longitude" IS NOT NULL AND "pinSource" IS NOT NULL)
  ),
  ADD CONSTRAINT "locations_pin_range" CHECK (
    "latitude" IS NULL OR ("latitude" BETWEEN -90 AND 90 AND "longitude" BETWEEN -180 AND 180)
  );

ALTER TABLE "location_services"
  ADD COLUMN "priceVisibility" "ServicePriceVisibility" NOT NULL DEFAULT 'PUBLIC';

-- Directory filters.
CREATE INDEX "locations_municipality_idx" ON "locations" ("municipality");
CREATE INDEX "dentist_profiles_specialty_idx" ON "dentist_profiles" ("specialty");
