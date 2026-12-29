-- Names in Latin characters and optional English texts for the English website (29 Dec 2026).
-- Empty Latin names are made from the Greek ones (ELOT 743) when shown; empty English texts fall back to the Greek ones.
ALTER TABLE "users" ADD COLUMN "nameLatin" TEXT;
ALTER TABLE "organizations" ADD COLUMN "publicNameLatin" TEXT;
ALTER TABLE "dentist_profiles" ADD COLUMN "displayNameLatin" TEXT,
  ADD COLUMN "biographyEn" TEXT NOT NULL DEFAULT '';
ALTER TABLE "dentist_services" ADD COLUMN "customNameEn" TEXT;
ALTER TABLE "location_services" ADD COLUMN "customNameEn" TEXT;
ALTER TABLE "appointments" ADD COLUMN "serviceNameEn" TEXT;
