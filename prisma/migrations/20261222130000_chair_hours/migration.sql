-- Each chair's weekly hours for rent, and the daily working time of day and month prices (21 Dec 2026).
CREATE TABLE "chair_hours" (
    "id" TEXT NOT NULL,
    "resourceId" TEXT NOT NULL,
    "weekday" INTEGER NOT NULL,
    "slot" INTEGER NOT NULL,
    "opensAt" INTEGER NOT NULL,
    "closesAt" INTEGER NOT NULL,

    CONSTRAINT "chair_hours_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "chair_hours_weekday_check" CHECK ("weekday" BETWEEN 1 AND 7),
    CONSTRAINT "chair_hours_slot_check" CHECK ("slot" IN (0, 1)),
    CONSTRAINT "chair_hours_time_check" CHECK ("opensAt" >= 0 AND "closesAt" <= 1440 AND "opensAt" < "closesAt")
);

CREATE UNIQUE INDEX "chair_hours_resourceId_weekday_slot_key" ON "chair_hours"("resourceId", "weekday", "slot");

ALTER TABLE "chair_hours" ADD CONSTRAINT "chair_hours_resourceId_fkey" FOREIGN KEY ("resourceId") REFERENCES "chair_resources"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "chair_rate_versions" ADD COLUMN "dailyStartMinute" INTEGER,
ADD COLUMN "dailyEndMinute" INTEGER;

ALTER TABLE "chair_rentals" ADD COLUMN "dailyStartMinute" INTEGER,
ADD COLUMN "dailyEndMinute" INTEGER,
ADD COLUMN "workWeekdays" INTEGER;
