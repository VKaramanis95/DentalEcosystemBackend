-- Dentists who rent a chair appear in "Find a dentist" on their rental days (25 Dec 2026).

-- The owner allows it per chair; the renter per rental.
ALTER TABLE "chair_listings" ADD COLUMN "rentersInDirectory" BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE "chair_rentals" ADD COLUMN "shownInDirectory" BOOLEAN NOT NULL DEFAULT true;

-- The renter's own services (an address's services belong to its owner).
CREATE TABLE "dentist_services" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "code" TEXT,
    "customName" TEXT,
    "durationMinutes" INTEGER NOT NULL,
    "priceFromMinor" INTEGER,
    "priceVisibility" "ServicePriceVisibility" NOT NULL DEFAULT 'PUBLIC',
    "currency" TEXT NOT NULL DEFAULT 'EUR',
    "position" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "dentist_services_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "dentist_services_name_check" CHECK (("code" IS NULL) <> ("customName" IS NULL)),
    CONSTRAINT "dentist_services_duration_check" CHECK ("durationMinutes" BETWEEN 5 AND 480),
    CONSTRAINT "dentist_services_price_check" CHECK ("priceFromMinor" IS NULL OR "priceFromMinor" >= 0)
);
CREATE INDEX "dentist_services_userId_position_idx" ON "dentist_services"("userId", "position");
CREATE INDEX "dentist_services_code_idx" ON "dentist_services"("code");
ALTER TABLE "dentist_services" ADD CONSTRAINT "dentist_services_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
