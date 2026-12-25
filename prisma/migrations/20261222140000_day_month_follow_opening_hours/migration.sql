-- Day and month rentals follow the clinic's opening hours; chair hours only limit hourly rentals (22 Dec 2026).
ALTER TABLE "chair_rate_versions" DROP COLUMN IF EXISTS "dailyStartMinute",
DROP COLUMN IF EXISTS "dailyEndMinute";

ALTER TABLE "chair_rentals" DROP COLUMN IF EXISTS "dailyStartMinute",
DROP COLUMN IF EXISTS "dailyEndMinute",
DROP COLUMN IF EXISTS "workWeekdays",
ADD COLUMN "workWeek" JSONB;
