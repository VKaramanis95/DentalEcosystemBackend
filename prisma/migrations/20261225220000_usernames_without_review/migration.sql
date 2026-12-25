-- Usernames no longer need staff approval (25 Dec 2026): a username applies at once, it only has to be free.
-- Waiting names become public; a rejected change falls back to the name that was public before (if any).

UPDATE "public_usernames"
SET "state" = 'APPROVED', "approvedUsername" = "username", "approvedNormalized" = "normalized", "rejectionReason" = NULL
WHERE "state" = 'PENDING'
  -- Never take a name another account shows (cannot happen through the API; kept safe here).
  AND NOT EXISTS (SELECT 1 FROM "public_usernames" other WHERE other."userId" <> "public_usernames"."userId" AND other."approvedNormalized" = "public_usernames"."normalized");

UPDATE "public_usernames"
SET "state" = 'APPROVED', "username" = "approvedUsername", "normalized" = "approvedNormalized", "rejectionReason" = NULL
WHERE "state" = 'REJECTED' AND "approvedUsername" IS NOT NULL;
