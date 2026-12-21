-- Each practice address declares how many chairs it has (decided 20 Dec 2026).
ALTER TABLE "locations" ADD COLUMN "chairCount" INTEGER NOT NULL DEFAULT 1;

-- Existing addresses: at least the number of chairs already listed there.
UPDATE "locations" AS l
SET "chairCount" = GREATEST(1, (SELECT COUNT(*) FROM "chair_resources" AS c WHERE c."locationId" = l."id"));
