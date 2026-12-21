-- Ratings after a finished chair rental (21 Dec 2026).
CREATE TYPE "RentalReviewSubject" AS ENUM ('RENTER', 'HOST');

CREATE TABLE "rental_reviews" (
    "id" TEXT NOT NULL,
    "rentalId" TEXT NOT NULL,
    "authorId" TEXT NOT NULL,
    "subjectId" TEXT NOT NULL,
    "subjectRole" "RentalReviewSubject" NOT NULL,
    "stars" INTEGER NOT NULL,
    "comment" TEXT NOT NULL DEFAULT '',
    "visibleAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "rental_reviews_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "rental_reviews_rentalId_subjectRole_key" ON "rental_reviews"("rentalId", "subjectRole");
CREATE INDEX "rental_reviews_subjectId_subjectRole_visibleAt_idx" ON "rental_reviews"("subjectId", "subjectRole", "visibleAt");

ALTER TABLE "rental_reviews" ADD CONSTRAINT "rental_reviews_rentalId_fkey" FOREIGN KEY ("rentalId") REFERENCES "chair_rentals"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "rental_reviews" ADD CONSTRAINT "rental_reviews_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "rental_reviews" ADD CONSTRAINT "rental_reviews_subjectId_fkey" FOREIGN KEY ("subjectId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
