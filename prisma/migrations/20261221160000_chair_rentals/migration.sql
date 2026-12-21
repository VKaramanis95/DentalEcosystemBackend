-- Chair rental requests and rentals (21 Dec 2026).
CREATE TYPE "ChairRentalStatus" AS ENUM ('PENDING', 'ACCEPTED', 'DECLINED', 'WITHDRAWN', 'EXPIRED');

CREATE TABLE "chair_rentals" (
    "id" TEXT NOT NULL,
    "chairId" TEXT NOT NULL,
    "renterId" TEXT NOT NULL,
    "unit" "ChairRateUnit" NOT NULL,
    "startsAt" TIMESTAMP(3) NOT NULL,
    "endsAt" TIMESTAMP(3) NOT NULL,
    "quantity" INTEGER NOT NULL,
    "rateVersionId" TEXT,
    "unitPriceMinor" INTEGER NOT NULL,
    "totalMinor" INTEGER NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'EUR',
    "taxIncluded" BOOLEAN NOT NULL DEFAULT true,
    "message" TEXT NOT NULL DEFAULT '',
    "status" "ChairRentalStatus" NOT NULL DEFAULT 'PENDING',
    "declineReason" TEXT,
    "autoDeclined" BOOLEAN NOT NULL DEFAULT false,
    "requestedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "decidedAt" TIMESTAMP(3),
    "decidedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "chair_rentals_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "chair_rentals_chairId_status_startsAt_idx" ON "chair_rentals"("chairId", "status", "startsAt");
CREATE INDEX "chair_rentals_renterId_status_idx" ON "chair_rentals"("renterId", "status");

ALTER TABLE "chair_rentals" ADD CONSTRAINT "chair_rentals_chairId_fkey" FOREIGN KEY ("chairId") REFERENCES "chair_resources"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "chair_rentals" ADD CONSTRAINT "chair_rentals_renterId_fkey" FOREIGN KEY ("renterId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "chair_rentals" ADD CONSTRAINT "chair_rentals_decidedById_fkey" FOREIGN KEY ("decidedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- At most one accepted rental per chair and time: the service checks it under a row lock on the chair.
