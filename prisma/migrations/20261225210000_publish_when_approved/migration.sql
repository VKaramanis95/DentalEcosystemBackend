-- A chair the owner asked to publish while its address waited for review is published when staff approve the address.
ALTER TABLE "chair_listings" ADD COLUMN "publishWhenApproved" BOOLEAN NOT NULL DEFAULT false;
