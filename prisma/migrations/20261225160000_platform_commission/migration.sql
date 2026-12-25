-- The platform's commission on chair rentals: one rate for everyone with its history, frozen on each rental.
CREATE TABLE "platform_commissions" (
    "id" TEXT NOT NULL,
    "basisPoints" INTEGER NOT NULL,
    "effectiveFrom" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "setById" TEXT,
    "note" TEXT NOT NULL DEFAULT '',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "platform_commissions_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "platform_commissions_basis_points_check" CHECK ("basisPoints" BETWEEN 0 AND 5000)
);

CREATE INDEX "platform_commissions_effectiveFrom_idx" ON "platform_commissions"("effectiveFrom");

-- Each rental keeps the commission of its request; rentals made before this had none.
ALTER TABLE "chair_rentals"
  ADD COLUMN "commissionBasisPoints" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "commissionMinor" INTEGER NOT NULL DEFAULT 0,
  ADD CONSTRAINT "chair_rentals_commission_check" CHECK ("commissionBasisPoints" BETWEEN 0 AND 5000 AND "commissionMinor" BETWEEN 0 AND "totalMinor");
