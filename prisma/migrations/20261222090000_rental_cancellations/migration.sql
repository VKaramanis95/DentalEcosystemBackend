-- Cancelling accepted rentals, and 14-day blocks after 3 cancellations in 90 days (22 Dec 2026).
ALTER TYPE "ChairRentalStatus" ADD VALUE 'CANCELLED';

CREATE TYPE "RentalSide" AS ENUM ('RENTER', 'HOST');

ALTER TABLE "chair_rentals" ADD COLUMN "cancelledAt" TIMESTAMP(3),
ADD COLUMN "cancelledById" TEXT,
ADD COLUMN "cancelledSide" "RentalSide",
ADD COLUMN "cancelReason" TEXT;

ALTER TABLE "chair_rentals" ADD CONSTRAINT "chair_rentals_cancelledById_fkey" FOREIGN KEY ("cancelledById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
CREATE INDEX "chair_rentals_cancelledById_cancelledSide_cancelledAt_idx" ON "chair_rentals"("cancelledById", "cancelledSide", "cancelledAt");

CREATE TABLE "rental_blocks" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "side" "RentalSide" NOT NULL,
    "until" TIMESTAMP(3) NOT NULL,
    "rentalId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "rental_blocks_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "rental_blocks_userId_side_until_idx" ON "rental_blocks"("userId", "side", "until");
CREATE INDEX "rental_blocks_side_until_idx" ON "rental_blocks"("side", "until");

ALTER TABLE "rental_blocks" ADD CONSTRAINT "rental_blocks_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
