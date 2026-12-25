-- Chairs no longer have hours of their own: every rental, by the hour, day or month, falls inside the clinic hours
-- (the address's RENTAL hours). Hourly renters pick their hours inside them.
DROP TABLE IF EXISTS "chair_hours";
