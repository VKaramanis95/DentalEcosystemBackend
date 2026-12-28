-- Patient reviews of completed visits (28 Dec 2026): stars at once, texts public after staff approval.

CREATE TYPE "ReviewTextState" AS ENUM ('NONE', 'PENDING', 'APPROVED', 'REJECTED');

CREATE TABLE "appointment_reviews" (
    "id" TEXT NOT NULL,
    "appointmentId" TEXT NOT NULL,
    "patientId" TEXT NOT NULL,
    "dentistId" TEXT NOT NULL,
    "rating" INTEGER NOT NULL,
    "comment" TEXT NOT NULL DEFAULT '',
    "commentState" "ReviewTextState" NOT NULL DEFAULT 'NONE',
    "commentRejectReason" TEXT,
    "reply" TEXT NOT NULL DEFAULT '',
    "replyState" "ReviewTextState" NOT NULL DEFAULT 'NONE',
    "replyRejectReason" TEXT,
    "repliedAt" TIMESTAMP(3),
    "hidden" BOOLEAN NOT NULL DEFAULT false,
    "hiddenReason" TEXT,
    "hiddenAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "appointment_reviews_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "appointment_reviews_rating_check" CHECK ("rating" BETWEEN 1 AND 5),
    CONSTRAINT "appointment_reviews_comment_check" CHECK (char_length("comment") <= 1000 AND (("comment" = '') = ("commentState" = 'NONE'))),
    CONSTRAINT "appointment_reviews_reply_check" CHECK (char_length("reply") <= 1000 AND (("reply" = '') = ("replyState" = 'NONE'))),
    CONSTRAINT "appointment_reviews_not_self_check" CHECK ("patientId" <> "dentistId")
);

CREATE UNIQUE INDEX "appointment_reviews_appointmentId_key" ON "appointment_reviews"("appointmentId");
CREATE INDEX "appointment_reviews_dentistId_createdAt_idx" ON "appointment_reviews"("dentistId", "createdAt");
CREATE INDEX "appointment_reviews_commentState_idx" ON "appointment_reviews"("commentState");
CREATE INDEX "appointment_reviews_replyState_idx" ON "appointment_reviews"("replyState");

ALTER TABLE "appointment_reviews" ADD CONSTRAINT "appointment_reviews_appointmentId_fkey" FOREIGN KEY ("appointmentId") REFERENCES "appointments"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "appointment_reviews" ADD CONSTRAINT "appointment_reviews_patientId_fkey" FOREIGN KEY ("patientId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "appointment_reviews" ADD CONSTRAINT "appointment_reviews_dentistId_fkey" FOREIGN KEY ("dentistId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
