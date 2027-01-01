-- Emails go out right after a change and from the jobs endpoint (30 Dec 2026). Before sending, a run claims the
-- email (emailClaimedAt), so two runs never send the same one; a failed send clears the claim, and a claim older
-- than 10 minutes (a run that stopped half way) may be taken again.
ALTER TABLE "notifications" ADD COLUMN "emailClaimedAt" TIMESTAMP(3);
