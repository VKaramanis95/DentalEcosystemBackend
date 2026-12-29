import { prisma } from "@/platform/database/db";
import { latinName, toLatin } from "@/platform/text/latin";
import type { DbClient } from "@/platform/database/transaction";
import { Review, publicAuthor, type ReviewProps, type ReviewTextState } from "../models/review.model";

/** A review with its author's public name, the dentist and the visit it is about. */
export interface ReviewView {
  review: Review;
  author: string;
  /** The author's short name on the English website (from the Latin name the patient chose, or made from `author`). */
  authorLatin: string;
  dentist: { id: string; displayName: string; displayNameLatin: string };
  visit: { startsAt: Date; timezone: string; serviceCode: string | null; serviceName: string | null; serviceNameEn: string | null; clinicName: string; clinicNameLatin: string };
}

export interface RatingSummary {
  average: number | null;
  count: number;
  /** Reviews with 1, 2, 3, 4 and 5 stars. */
  stars: [number, number, number, number, number];
}

export type ModerationFilter = "TO_CHECK" | "HIDDEN" | "ALL";

export interface ReviewsRepository {
  create(props: Omit<ReviewProps, "id" | "createdAt" | "commentRejectReason" | "reply" | "replyState" | "replyRejectReason" | "repliedAt" | "hidden" | "hiddenReason" | "hiddenAt">, db?: DbClient): Promise<Review>;
  findById(id: string, db?: DbClient): Promise<Review | null>;
  findByAppointment(appointmentId: string, db?: DbClient): Promise<Review | null>;
  save(review: Review, db?: DbClient): Promise<void>;
  findView(id: string, db?: DbClient): Promise<ReviewView | null>;
  /** Every review of the dentist (newest first), for the dentist. */
  listForDentist(dentistId: string, page: { skip: number; take: number }, db?: DbClient): Promise<{ items: ReviewView[]; total: number }>;
  /** The reviews a patient wrote, newest first. */
  listForPatient(patientId: string, page: { skip: number; take: number }, db?: DbClient): Promise<{ items: ReviewView[]; total: number }>;
  /** What the public sees: not hidden, newest first. */
  listPublic(dentistId: string, page: { skip: number; take: number }, db?: DbClient): Promise<{ items: ReviewView[]; total: number }>;
  summary(dentistId: string, db?: DbClient): Promise<RatingSummary>;
  listForModeration(filter: ModerationFilter, page: { skip: number; take: number }, db?: DbClient): Promise<{ items: ReviewView[]; total: number }>;
}

const SELECT = {
  id: true, appointmentId: true, patientId: true, dentistId: true, rating: true, comment: true, commentState: true,
  commentRejectReason: true, reply: true, replyState: true, replyRejectReason: true, repliedAt: true, hidden: true,
  hiddenReason: true, hiddenAt: true, createdAt: true,
} as const;

const VIEW_SELECT = {
  ...SELECT,
  patient: { select: { name: true, nameLatin: true, firstName: true, lastName: true } },
  dentist: { select: { id: true, name: true, dentistProfile: { select: { displayName: true, displayNameLatin: true } } } },
  appointment: { select: { startsAt: true, timezone: true, serviceCode: true, serviceName: true, serviceNameEn: true, location: { select: { organization: { select: { publicName: true, publicNameLatin: true } } } } } },
} as const;

type Row = ReviewProps;
type ViewRow = Row & {
  patient: { name: string; nameLatin: string | null; firstName: string | null; lastName: string | null };
  dentist: { id: string; name: string; dentistProfile: { displayName: string; displayNameLatin: string | null } | null };
  appointment: { startsAt: Date; timezone: string; serviceCode: string | null; serviceName: string | null; serviceNameEn: string | null; location: { organization: { publicName: string; publicNameLatin: string | null } } };
};

const toReview = (row: Row) => Review.fromProps({ ...row, commentState: row.commentState as ReviewTextState, replyState: row.replyState as ReviewTextState });

const toView = (row: ViewRow): ReviewView => {
  const author = publicAuthor(row.patient.firstName, row.patient.lastName, row.patient.name);
  const dentistName = row.dentist.dentistProfile?.displayName ?? row.dentist.name;
  const organization = row.appointment.location.organization;
  return {
    review: toReview(row),
    author,
    authorLatin: row.patient.nameLatin ? publicAuthor(null, null, row.patient.nameLatin) : toLatin(author),
    dentist: { id: row.dentist.id, displayName: dentistName, displayNameLatin: latinName(dentistName, row.dentist.dentistProfile?.displayNameLatin) },
    visit: {
      startsAt: row.appointment.startsAt,
      timezone: row.appointment.timezone,
      serviceCode: row.appointment.serviceCode,
      serviceName: row.appointment.serviceName,
      serviceNameEn: row.appointment.serviceNameEn,
      clinicName: organization.publicName,
      clinicNameLatin: latinName(organization.publicName, organization.publicNameLatin),
    },
  };
};

const MODERATION_WHERE: Record<ModerationFilter, object> = {
  TO_CHECK: { OR: [{ commentState: "PENDING" as const }, { replyState: "PENDING" as const }] },
  HIDDEN: { hidden: true },
  ALL: {},
};

export class PrismaReviewsRepository implements ReviewsRepository {
  async create(props: Parameters<ReviewsRepository["create"]>[0], db: DbClient = prisma): Promise<Review> {
    return toReview((await db.appointmentReview.create({ data: props, select: SELECT })) as Row);
  }

  async findById(id: string, db: DbClient = prisma): Promise<Review | null> {
    const row = await db.appointmentReview.findUnique({ where: { id }, select: SELECT });
    return row ? toReview(row as Row) : null;
  }

  async findByAppointment(appointmentId: string, db: DbClient = prisma): Promise<Review | null> {
    const row = await db.appointmentReview.findUnique({ where: { appointmentId }, select: SELECT });
    return row ? toReview(row as Row) : null;
  }

  async save(review: Review, db: DbClient = prisma): Promise<void> {
    const p = review.toSnapshot();
    await db.appointmentReview.update({
      where: { id: p.id },
      data: {
        commentState: p.commentState, commentRejectReason: p.commentRejectReason, reply: p.reply, replyState: p.replyState,
        replyRejectReason: p.replyRejectReason, repliedAt: p.repliedAt, hidden: p.hidden, hiddenReason: p.hiddenReason, hiddenAt: p.hiddenAt,
      },
    });
  }

  async findView(id: string, db: DbClient = prisma): Promise<ReviewView | null> {
    const row = await db.appointmentReview.findUnique({ where: { id }, select: VIEW_SELECT });
    return row ? toView(row as unknown as ViewRow) : null;
  }

  private async page(where: object, page: { skip: number; take: number }, db: DbClient) {
    const [rows, total] = await Promise.all([
      db.appointmentReview.findMany({ where, select: VIEW_SELECT, orderBy: { createdAt: "desc" }, skip: page.skip, take: page.take }),
      db.appointmentReview.count({ where }),
    ]);
    return { items: (rows as unknown as ViewRow[]).map(toView), total };
  }

  listForDentist(dentistId: string, page: { skip: number; take: number }, db: DbClient = prisma) {
    return this.page({ dentistId }, page, db);
  }

  listForPatient(patientId: string, page: { skip: number; take: number }, db: DbClient = prisma) {
    return this.page({ patientId }, page, db);
  }

  listPublic(dentistId: string, page: { skip: number; take: number }, db: DbClient = prisma) {
    return this.page({ dentistId, hidden: false }, page, db);
  }

  listForModeration(filter: ModerationFilter, page: { skip: number; take: number }, db: DbClient = prisma) {
    return this.page(MODERATION_WHERE[filter], page, db);
  }

  async summary(dentistId: string, db: DbClient = prisma): Promise<RatingSummary> {
    const rows = await db.appointmentReview.groupBy({ by: ["rating"], where: { dentistId, hidden: false }, _count: { _all: true } });
    const stars: RatingSummary["stars"] = [0, 0, 0, 0, 0];
    for (const row of rows) stars[row.rating - 1] = row._count._all;
    const count = stars.reduce((sum, n) => sum + n, 0);
    const average = count ? Math.round((stars.reduce((sum, n, i) => sum + n * (i + 1), 0) / count) * 10) / 10 : null;
    return { average, count, stars };
  }
}
