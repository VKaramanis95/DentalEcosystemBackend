-- CreateEnum
CREATE TYPE "ChairType" AS ENUM ('STATION');

-- CreateEnum
CREATE TYPE "ChairListingState" AS ENUM ('DRAFT', 'PENDING_REVIEW', 'PUBLISHED', 'REJECTED', 'UNPUBLISHED');

-- CreateEnum
CREATE TYPE "ChairRateUnit" AS ENUM ('HOUR', 'DAY', 'CALENDAR_MONTH');

-- CreateEnum
CREATE TYPE "ChairFacilityAvailability" AS ENUM ('INCLUDED', 'EXTRA');

-- CreateTable
CREATE TABLE "chair_resources" (
    "id" TEXT NOT NULL,
    "locationId" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "type" "ChairType" NOT NULL DEFAULT 'STATION',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "chair_resources_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "chair_listings" (
    "id" TEXT NOT NULL,
    "resourceId" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "conditions" TEXT NOT NULL DEFAULT '',
    "exclusions" TEXT NOT NULL DEFAULT '',
    "state" "ChairListingState" NOT NULL DEFAULT 'DRAFT',
    "submittedAt" TIMESTAMP(3),
    "reviewedAt" TIMESTAMP(3),
    "reviewedById" TEXT,
    "rejectionReason" TEXT,
    "publishedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "chair_listings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "chair_listing_facilities" (
    "id" TEXT NOT NULL,
    "listingId" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "availability" "ChairFacilityAvailability" NOT NULL,
    "extraPriceMinor" INTEGER,

    CONSTRAINT "chair_listing_facilities_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "chair_rate_versions" (
    "id" TEXT NOT NULL,
    "listingId" TEXT NOT NULL,
    "unit" "ChairRateUnit" NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "priceMinor" INTEGER NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'EUR',
    "minimumUnits" INTEGER NOT NULL DEFAULT 1,
    "taxIncluded" BOOLEAN NOT NULL DEFAULT true,
    "effectiveFrom" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "chair_rate_versions_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "chair_resources_locationId_code_key" ON "chair_resources"("locationId", "code");

-- CreateIndex
CREATE UNIQUE INDEX "chair_listings_resourceId_key" ON "chair_listings"("resourceId");

-- CreateIndex
CREATE INDEX "chair_listings_state_submittedAt_idx" ON "chair_listings"("state", "submittedAt");

-- CreateIndex
CREATE UNIQUE INDEX "chair_listing_facilities_listingId_code_key" ON "chair_listing_facilities"("listingId", "code");

-- CreateIndex
CREATE INDEX "chair_rate_versions_listingId_unit_effectiveFrom_idx" ON "chair_rate_versions"("listingId", "unit", "effectiveFrom");

-- AddForeignKey
ALTER TABLE "chair_resources" ADD CONSTRAINT "chair_resources_locationId_fkey" FOREIGN KEY ("locationId") REFERENCES "locations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "chair_listings" ADD CONSTRAINT "chair_listings_resourceId_fkey" FOREIGN KEY ("resourceId") REFERENCES "chair_resources"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "chair_listings" ADD CONSTRAINT "chair_listings_reviewedById_fkey" FOREIGN KEY ("reviewedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "chair_listing_facilities" ADD CONSTRAINT "chair_listing_facilities_listingId_fkey" FOREIGN KEY ("listingId") REFERENCES "chair_listings"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "chair_rate_versions" ADD CONSTRAINT "chair_rate_versions_listingId_fkey" FOREIGN KEY ("listingId") REFERENCES "chair_listings"("id") ON DELETE CASCADE ON UPDATE CASCADE;
