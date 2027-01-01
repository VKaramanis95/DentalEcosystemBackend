-- The language each user reads the platform in (29 Dec 2026): emails are written in it. Greek until the user signs up,
-- signs in or switches language on the English website.
ALTER TABLE "users" ADD COLUMN "locale" TEXT NOT NULL DEFAULT 'el';
ALTER TABLE "users" ADD CONSTRAINT "users_locale_check" CHECK ("locale" IN ('el', 'en'));
