import { prisma } from "@/platform/database/db";
import type { DbClient } from "@/platform/database/transaction";
import { User, type AccountType, type UserStatus } from "../models/user.model";

/** The only place that reads and writes users through Prisma. Maps Prisma records <-> the User model. */
export interface UserListQuery {
  skip: number;
  take: number;
  /** Part of the name or email, any case. */
  q?: string;
  accountType?: AccountType;
  status?: UserStatus;
}

export interface UsersRepository {
  findById(id: string, db?: DbClient): Promise<User | null>;
  list(query: UserListQuery, db?: DbClient): Promise<{ items: User[]; total: number }>;
  /** Saves the fields the User model is allowed to change. */
  save(user: User, db?: DbClient): Promise<void>;
  delete(id: string, db?: DbClient): Promise<void>;
}

const USER_SELECT = {
  id: true,
  name: true,
  firstName: true,
  lastName: true,
  nameLatin: true,
  locale: true,
  email: true,
  emailVerified: true,
  image: true,
  accountType: true,
  verificationStatus: true,
  status: true,
  lastLoginAt: true,
  closureRequestedAt: true,
  closedAt: true,
  createdAt: true,
  updatedAt: true,
  // Active staff roles only
  staffRoles: { where: { revokedAt: null }, select: { role: true, grantedAt: true }, orderBy: { grantedAt: "asc" } },
} as const;

export class PrismaUsersRepository implements UsersRepository {
  async findById(id: string, db: DbClient = prisma): Promise<User | null> {
    const row = await db.user.findUnique({ where: { id }, select: USER_SELECT });
    return row ? User.fromPersistence(row) : null;
  }

  async list({ skip, take, q, accountType, status }: UserListQuery, db: DbClient = prisma): Promise<{ items: User[]; total: number }> {
    const contains = q ? { contains: q, mode: "insensitive" as const } : undefined;
    const where = {
      ...(contains ? { OR: [{ email: contains }, { name: contains }] } : {}),
      ...(accountType ? { accountType } : {}),
      ...(status ? { status } : {}),
    };
    const [rows, total] = await Promise.all([
      db.user.findMany({ where, select: USER_SELECT, orderBy: { createdAt: "desc" }, skip, take }),
      db.user.count({ where }),
    ]);
    return { items: rows.map((row) => User.fromPersistence(row)), total };
  }

  async save(user: User, db: DbClient = prisma): Promise<void> {
    const state = user.toSnapshot();
    await db.user.update({
      where: { id: state.id },
      data: {
        name: state.name,
        firstName: state.firstName,
        lastName: state.lastName,
        nameLatin: state.nameLatin ?? null,
        locale: state.locale ?? "el",
        emailVerified: state.emailVerified,
        status: state.status,
        verificationStatus: state.verificationStatus,
        lastLoginAt: state.lastLoginAt,
        closureRequestedAt: state.closureRequestedAt,
        closedAt: state.closedAt,
      },
    });
  }

  async delete(id: string, db: DbClient = prisma): Promise<void> {
    await db.user.delete({ where: { id } });
  }
}
