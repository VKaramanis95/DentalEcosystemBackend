-- The owner can take an address off public view and turn it on again (20 Dec 2026).
ALTER TABLE "locations" ADD COLUMN "active" BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE "locations" ADD COLUMN "deactivatedAt" TIMESTAMP(3);
