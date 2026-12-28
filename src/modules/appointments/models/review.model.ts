import { ReviewStateError } from "../errors/appointments.errors";

/**
 * A patient's review of a completed visit (28 Dec 2026, v2.5: "only the patient of an eligible completed visit; one
 * review; public pseudonym or abbreviated name and approved text only; no clinical/contact data"). Stars count at once.
 * The comment, and the dentist's one public reply, show once staff approve them; staff can hide a whole review.
 * No editing in this release.
 */
export const REVIEW_WINDOW_DAYS = 30;
export const MAX_REVIEW_TEXT = 1000;
export const REVIEW_TEXT_STATES = ["NONE", "PENDING", "APPROVED", "REJECTED"] as const;
export type ReviewTextState = (typeof REVIEW_TEXT_STATES)[number];
export type ReviewPart = "COMMENT" | "REPLY";

export interface ReviewProps {
  id: string;
  appointmentId: string;
  patientId: string;
  dentistId: string;
  rating: number;
  comment: string;
  commentState: ReviewTextState;
  commentRejectReason: string | null;
  reply: string;
  replyState: ReviewTextState;
  replyRejectReason: string | null;
  repliedAt: Date | null;
  hidden: boolean;
  hiddenReason: string | null;
  hiddenAt: Date | null;
  createdAt: Date;
}

/** Until when a visit closed at `closedAt` can be reviewed. */
export const reviewDeadline = (closedAt: Date): Date => new Date(closedAt.getTime() + REVIEW_WINDOW_DAYS * 86_400_000);

/** "Νίκος Ασθενής" → "Νίκος Α." (the public name of a reviewer). */
export function publicAuthor(firstName: string | null, lastName: string | null, name: string): string {
  const first = (firstName ?? "").trim() || name.trim().split(/\s+/)[0] || "";
  const last = (lastName ?? "").trim() || (firstName ? "" : name.trim().split(/\s+/)[1] ?? "");
  return last ? `${first} ${last[0]!.toLocaleUpperCase("el")}.` : first;
}

export class Review {
  private constructor(private props: ReviewProps) {}

  static fromProps(props: ReviewProps): Review {
    return new Review({ ...props });
  }

  get id() { return this.props.id; }
  get dentistId() { return this.props.dentistId; }
  get patientId() { return this.props.patientId; }

  toSnapshot(): ReviewProps {
    return { ...this.props };
  }

  /** Whether the dentist can write (again, after a rejection) their reply. */
  canReply(): boolean {
    return !this.props.hidden && (this.props.replyState === "NONE" || this.props.replyState === "REJECTED");
  }

  reply(text: string, now: Date): void {
    if (!this.canReply()) throw new ReviewStateError(this.props.hidden ? "HIDDEN" : "ALREADY_REPLIED");
    Object.assign(this.props, { reply: text, replyState: "PENDING", replyRejectReason: null, repliedAt: now });
  }

  /** Staff approve or reject a PENDING comment or reply; a rejection needs a reason (the author sees it). */
  moderate(part: ReviewPart, decision: "APPROVED" | "REJECTED", reason: string | null): void {
    const key = part === "COMMENT" ? "commentState" : "replyState";
    if (this.props[key] !== "PENDING") throw new ReviewStateError("NOT_PENDING");
    if (decision === "REJECTED" && !reason) throw new ReviewStateError("REASON_REQUIRED");
    this.props[key] = decision;
    if (part === "COMMENT") this.props.commentRejectReason = decision === "REJECTED" ? reason : null;
    else this.props.replyRejectReason = decision === "REJECTED" ? reason : null;
  }

  /** Staff hide the whole review (stars included) with a reason, or show it again. */
  setHidden(hidden: boolean, reason: string | null, now: Date): void {
    if (hidden && !reason) throw new ReviewStateError("REASON_REQUIRED");
    Object.assign(this.props, hidden ? { hidden, hiddenReason: reason, hiddenAt: now } : { hidden, hiddenReason: null, hiddenAt: null });
  }
}
