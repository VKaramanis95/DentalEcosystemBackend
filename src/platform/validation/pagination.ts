import { z } from "zod";

export const MAX_PAGE_SIZE = 100;
export const DEFAULT_PAGE_SIZE = 20;

/**
 * Standard list query: ?page=1&limit=20&sort=-createdAt
 * A leading "-" means descending. Each endpoint passes its own allowed sort fields.
 */
export function paginationQuery<const TField extends string>(allowedSortFields: readonly [TField, ...TField[]]) {
  const sortValues = allowedSortFields.flatMap((field) => [field, `-${field}`]) as [string, ...string[]];
  return z.object({
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(MAX_PAGE_SIZE).default(DEFAULT_PAGE_SIZE),
    sort: z.enum(sortValues).optional(),
  });
}

export interface PageRequest {
  page: number;
  limit: number;
}

export interface PageMeta {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

export interface SortOrder<TField extends string> {
  field: TField;
  direction: "asc" | "desc";
}

/** Prisma `skip`/`take` for a page request. */
export function toSkipTake({ page, limit }: PageRequest): { skip: number; take: number } {
  return { skip: (page - 1) * limit, take: limit };
}

export function parseSort<TField extends string>(sort: string | undefined): SortOrder<TField> | undefined {
  if (!sort) return undefined;
  return sort.startsWith("-")
    ? { field: sort.slice(1) as TField, direction: "desc" }
    : { field: sort as TField, direction: "asc" };
}

export function buildPageMeta({ page, limit }: PageRequest, total: number): PageMeta {
  return { page, limit, total, totalPages: total === 0 ? 0 : Math.ceil(total / limit) };
}

export interface Page<T> {
  items: T[];
  total: number;
}
