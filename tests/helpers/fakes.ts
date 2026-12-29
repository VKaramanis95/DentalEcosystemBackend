import type { OpeningDay } from "@/modules/practices";
import type { PersonSummary } from "@/modules/practices/contracts";
import type { Page } from "@/platform/validation/pagination";
import type { DbClient } from "@/platform/database/transaction";
import { ChairListing, type ChairListingState, type ChairRateInput } from "@/modules/rent-a-chair/models/chair.model";
import type { ChairRecord, ChairReviewItem, ChairsRepository, NewChair, PublishedChair, PublishedChairQuery } from "@/modules/rent-a-chair/repositories/chairs.repository";
import { PublicUsername } from "@/modules/identity/models/username.model";
import type { UsernamesRepository } from "@/modules/identity/repositories/usernames.repository";
import { DentistProfile, type DentistProfileProps } from "@/modules/profiles/models/dentist-profile.model";
import { Licence, type LicenceProps } from "@/modules/verification/models/licence.model";
import {
  Location,
  PracticeLink,
  type NewLocationValues,
  type NewPracticeLinkValues,
  type PracticeApprovalState,
  type PremisesReviewState,
} from "@/modules/practices/models/practice.model";
import type {
  LocationReviewItem,
  LocationWithOrganization,
  MyPractice,
  OrganizationRecord,
  PracticesRepository,
} from "@/modules/practices/repositories/practices.repository";
import type { DentistProfilesRepository } from "@/modules/profiles/repositories/dentist-profiles.repository";
import type { LicenceForReview, LicenceReviewQuery, LicencesRepository } from "@/modules/verification/repositories/licences.repository";
import type { PlatformRole, User } from "@/modules/identity/models/user.model";
import type { SessionsRepository } from "@/modules/identity/repositories/sessions.repository";
import type { StaffRolesRepository } from "@/modules/identity/repositories/staff-roles.repository";
import type { UserListQuery, UsersRepository } from "@/modules/identity/repositories/users.repository";
import type { AuditEntry, AuditRecorder } from "@/platform/audit/audit.types";
import { ChairRental, type NewRentalProps, type RentalSide, type RentalStatus } from "@/modules/rent-a-chair/models/rental.model";
import type { RentalListQuery, RentalParty, RentalView, RentalsRepository } from "@/modules/rent-a-chair/repositories/rentals.repository";
import type { ReviewsRepository } from "@/modules/rent-a-chair/repositories/reviews.repository";
import type { NewReviewProps, RatingSummary, ReviewProps, ReviewSubject } from "@/modules/rent-a-chair/models/review.model";

/** In-memory test doubles for repositories and the audit recorder. */

export class InMemoryUsersRepository implements UsersRepository {
  readonly users = new Map<string, User>();
  saved: User[] = [];
  deleted: string[] = [];

  add(...users: User[]): this {
    users.forEach((user) => this.users.set(user.id, user));
    return this;
  }
  async findById(id: string): Promise<User | null> {
    return this.users.get(id) ?? null;
  }
  async list({ skip, take, q, accountType, status }: UserListQuery): Promise<{ items: User[]; total: number }> {
    const needle = q?.toLowerCase();
    const all = [...this.users.values()].filter(
      (user) =>
        (!needle || user.email.toLowerCase().includes(needle) || user.name.toLowerCase().includes(needle)) &&
        (!accountType || user.accountType === accountType) &&
        (!status || user.status === status),
    );
    return { items: all.slice(skip, skip + take), total: all.length };
  }
  async save(user: User): Promise<void> {
    this.saved.push(user);
    this.users.set(user.id, user);
  }
  async delete(id: string): Promise<void> {
    this.deleted.push(id);
    this.users.delete(id);
  }
}

export class InMemoryStaffRolesRepository implements StaffRolesRepository {
  active: Array<{ userId: string; role: PlatformRole; assignedById: string | null }> = [];
  async hasActiveRole(userId: string, role: PlatformRole): Promise<boolean> {
    return this.active.some((entry) => entry.userId === userId && entry.role === role);
  }
  async assign(userId: string, role: PlatformRole, assignedById: string | null): Promise<void> {
    this.active.push({ userId, role, assignedById });
  }
  async revoke(userId: string, role: PlatformRole): Promise<number> {
    const before = this.active.length;
    this.active = this.active.filter((entry) => !(entry.userId === userId && entry.role === role));
    return before - this.active.length;
  }
}

export class FakeSessionsRepository implements SessionsRepository {
  revokedFor: string[] = [];
  async revokeAllForUser(userId: string): Promise<number> {
    this.revokedFor.push(userId);
    return 2;
  }
}

export class FakeAudit implements AuditRecorder {
  entries: AuditEntry[] = [];
  async record(entry: AuditEntry): Promise<void> {
    this.entries.push(entry);
  }
}

export const fakeTx = {} as DbClient;

/** Runs the work immediately and counts how many transactions were opened. */
export function fakeTransactionRunner(): { run: <T>(work: (tx: DbClient) => Promise<T>) => Promise<T>; count: () => number } {
  let count = 0;
  return {
    run: async (work) => {
      count += 1;
      return work(fakeTx);
    },
    count: () => count,
  };
}

/** In-memory licences; ids are "licence-1", "licence-2", … in creation order. */
export class InMemoryLicencesRepository implements LicencesRepository {
  readonly rows: Licence[] = [];
  saved: Licence[] = [];
  private nextId = 1;

  async findCurrentForUser(userId: string): Promise<Licence | null> {
    const mine = this.rows.filter((row) => row.userId === userId);
    return mine.at(-1) ?? null;
  }
  async findById(id: string): Promise<Licence | null> {
    return this.rows.find((row) => row.id === id) ?? null;
  }
  async create(data: Omit<LicenceProps, "id" | "createdAt" | "updatedAt">): Promise<Licence> {
    const licence = Licence.fromPersistence({ ...data, id: `licence-${this.nextId++}`, createdAt: data.submittedAt, updatedAt: data.submittedAt });
    this.rows.push(licence);
    return licence;
  }
  async save(licence: Licence): Promise<void> {
    this.saved.push(licence);
  }
  async listForReview({ status, skip, take }: LicenceReviewQuery): Promise<{ items: LicenceForReview[]; total: number }> {
    const matching = this.rows.filter((row) => !status || row.status === status);
    const items = matching.slice(skip, skip + take).map((licence) => ({
      licence,
      owner: { id: licence.userId, firstName: "Nikos", lastName: "Dentist", name: "Nikos Dentist", email: "nikos@example.com", accountType: "DENTIST" as const },
    }));
    return { items, total: matching.length };
  }
}

/** In-memory dentist profiles, keyed by user id. */
export class InMemoryDentistProfilesRepository implements DentistProfilesRepository {
  readonly rows = new Map<string, DentistProfile>();

  async findByUserId(userId: string): Promise<DentistProfile | null> {
    return this.rows.get(userId) ?? null;
  }
  async upsert(userId: string, values: Omit<DentistProfileProps, "userId" | "createdAt" | "updatedAt">): Promise<DentistProfile> {
    const now = new Date("2026-12-19T10:00:00.000Z");
    const createdAt = this.rows.get(userId)?.createdAt ?? now;
    const profile = DentistProfile.fromPersistence({ userId, ...values, createdAt, updatedAt: now });
    this.rows.set(userId, profile);
    return profile;
  }
}

/** In-memory clinics, addresses and practice links. Ids are "org-1", "loc-1", "link-1", … */
export class InMemoryPracticesRepository implements PracticesRepository {
  readonly organizations = new Map<string, OrganizationRecord>();
  readonly locations = new Map<string, Location>();
  readonly links = new Map<string, PracticeLink>();
  /** Names and emails of users, for the request and review lists. */
  readonly people = new Map<string, PersonSummary>();
  private next = 1;
  private id(prefix: string): string {
    return `${prefix}-${this.next++}`;
  }

  async createClinic(input: { publicName: string; legalName: string | null; location: NewLocationValues; ownerId: string; now: Date }) {
    const organization: OrganizationRecord = {
      id: this.id("org"), kind: "CLINIC", publicName: input.publicName, legalName: input.legalName, ownerIds: [input.ownerId], createdAt: input.now, updatedAt: input.now,
    };
    this.organizations.set(organization.id, organization);
    const location = await this.addLocation(organization.id, input.location, input.ownerId, input.now);
    return { organization, location };
  }
  async findOrganization(id: string) {
    const organization = this.organizations.get(id);
    return organization ? { ...organization, ownerIds: [...organization.ownerIds] } : null;
  }
  async updateOrganization(id: string, names: { publicName: string; legalName: string | null }) {
    const organization = { ...this.organizations.get(id)!, ...names };
    this.organizations.set(id, organization);
    return organization;
  }
  async addLocation(organizationId: string, values: NewLocationValues, ownerId: string, now: Date) {
    const location = Location.fromPersistence({ ...values, id: this.id("loc"), organizationId, createdAt: now, updatedAt: now });
    // A copy, like a database row: changing the returned object does not change what is stored.
    this.locations.set(location.id, Location.fromPersistence(location.toSnapshot()));
    await this.createLink(PracticeLink.owned(ownerId, location.id, now));
    return location;
  }
  async findLocation(id: string) {
    const location = this.locations.get(id);
    return location ? Location.fromPersistence(location.toSnapshot()) : null;
  }
  async saveLocation(location: Location) {
    this.locations.set(location.id, Location.fromPersistence(location.toSnapshot()));
  }
  async savePinIfUnchanged(
    id: string,
    address: { addressLine1: string; postalCode: string; municipality: string },
    pin: { latitude: number; longitude: number; source: "AUTO" | "OWNER" },
  ) {
    const current = this.locations.get(id)?.toSnapshot();
    if (!current || current.pinSource !== null || current.addressLine1 !== address.addressLine1 ||
        current.postalCode !== address.postalCode || current.municipality !== address.municipality) return false;
    this.locations.set(id, Location.fromPersistence({ ...current, latitude: pin.latitude, longitude: pin.longitude, pinSource: pin.source }));
    return true;
  }
  /** Chairs at an address; tests that use chairs point this at the chairs fake. */
  chairsAt: (locationId: string) => number = () => 0;
  async listOrganizationLocations(organizationId: string) {
    return [...this.locations.values()].filter((location) => location.organizationId === organizationId).map((location) => Location.fromPersistence(location.toSnapshot()));
  }
  async countChairs(locationId: string) {
    return this.chairsAt(locationId);
  }
  async deleteLocation(id: string) {
    this.locations.delete(id);
    for (const [linkId, link] of this.links) if (link.locationId === id) this.links.delete(linkId);
  }
  async deleteOrganization(id: string) {
    for (const location of await this.listOrganizationLocations(id)) await this.deleteLocation(location.id);
    this.organizations.delete(id);
  }
  private withOrganization(location: Location): LocationWithOrganization {
    const { id, publicName, legalName } = this.organizations.get(location.organizationId)!;
    return { location, organization: { id, publicName, legalName } };
  }
  async listLocationsForReview({ state, skip, take }: { state?: PremisesReviewState; skip: number; take: number }): Promise<Page<LocationReviewItem>> {
    const matching = [...this.locations.values()]
      .filter((location) => !state || location.reviewState === state)
      .map((location) => ({ ...this.withOrganization(location), owners: this.organizations.get(location.organizationId)!.ownerIds.map((id) => this.person(id)) }));
    return { items: matching.slice(skip, skip + take), total: matching.length };
  }
  private person(id: string): PersonSummary {
    return this.people.get(id) ?? { id, firstName: null, lastName: null, name: id, email: `${id}@example.com` };
  }
  async findLink(dentistId: string, locationId: string) {
    const link = [...this.links.values()].find((item) => item.dentistId === dentistId && item.locationId === locationId);
    return link ? PracticeLink.fromPersistence(link.toSnapshot()) : null;
  }
  async createLink(values: NewPracticeLinkValues) {
    const link = PracticeLink.fromPersistence({ ...values, id: this.id("link"), createdAt: values.requestedAt, updatedAt: values.requestedAt });
    this.links.set(link.id, link);
    return PracticeLink.fromPersistence(link.toSnapshot());
  }
  async listMyPractices(dentistId: string): Promise<MyPractice[]> {
    return [...this.links.values()]
      .filter((link) => link.dentistId === dentistId && link.source === "OWNED")
      .map((link) => {
        const location = this.locations.get(link.locationId)!;
        const view = this.withOrganization(location);
        return { ...view, link, isOwner: this.organizations.get(location.organizationId)!.ownerIds.includes(dentistId) };
      });
  }
}

/** Chairs kept in memory; reads the address data from the practices fake for the review list. */
export class InMemoryChairsRepository implements ChairsRepository {
  readonly chairs = new Map<string, ChairRecord>();
  private next = 1;
  constructor(private readonly practices: InMemoryPracticesRepository) {
    practices.chairsAt = (locationId) => [...this.chairs.values()].filter((chair) => chair.locationId === locationId).length;
  }

  private copy(chair: ChairRecord): ChairRecord {
    return {
      ...chair,
      listing: ChairListing.fromPersistence(chair.listing.toSnapshot()),
      rateVersions: chair.rateVersions.map((rate) => ({ ...rate })),
      hours: chair.hours.map((day) => ({ ...day, intervals: day.intervals.map((interval) => ({ ...interval })) })),
    };
  }
  async listForLocation(locationId: string) {
    return [...this.chairs.values()].filter((chair) => chair.locationId === locationId).sort((a, b) => a.code.localeCompare(b.code)).map((chair) => this.copy(chair));
  }
  async findById(id: string) {
    const chair = this.chairs.get(id);
    return chair ? this.copy(chair) : null;
  }
  async codeTaken(locationId: string, code: string, exceptChairId: string | null) {
    return [...this.chairs.values()].some((chair) => chair.locationId === locationId && chair.id !== exceptChairId && chair.code.toLowerCase() === code.toLowerCase());
  }
  async create(input: NewChair) {
    const id = `chair-${this.next++}`;
    const chair: ChairRecord = {
      id, locationId: input.locationId, code: input.code, type: "STATION", createdAt: input.now, updatedAt: input.now,
      listing: ChairListing.fromPersistence({ ...input.listing, id: `listing-${id}` }),
      rateVersions: input.rates.map((rate, index) => ({ ...rate, id: `rate-${this.next++}-${index}`, active: true, currency: "EUR", effectiveFrom: input.now })),
      hours: [],
    };
    this.chairs.set(id, chair);
    return this.copy(chair);
  }
  async updateCode(chairId: string, code: string) {
    this.chairs.get(chairId)!.code = code;
  }
  async saveListing(listing: ChairListing) {
    const chair = [...this.chairs.values()].find((candidate) => candidate.listing.id === listing.id)!;
    chair.listing = ChairListing.fromPersistence(listing.toSnapshot());
  }
  async addRateVersions(listingId: string, versions: (ChairRateInput & { active: boolean })[], _createdById: string, now: Date) {
    const chair = [...this.chairs.values()].find((candidate) => candidate.listing.id === listingId)!;
    for (const version of versions) chair.rateVersions.push({ ...version, id: `rate-${String(this.next++).padStart(6, "0")}`, currency: "EUR", effectiveFrom: now });
  }
  async replaceHours(chairId: string, days: OpeningDay[]) {
    this.chairs.get(chairId)!.hours = days.map((day) => ({ ...day, intervals: day.intervals.map((interval) => ({ ...interval })) }));
  }
  async delete(chairId: string) {
    this.chairs.delete(chairId);
  }
  /** Approved usernames of clinic owners, for the public search. */
  readonly hostUsernames = new Map<string, string>();

  private async published(chair: ChairRecord, viewerId: string): Promise<PublishedChair | null> {
    const location = await this.practices.findLocation(chair.locationId);
    if (!location?.isPublic() || chair.listing.state !== "PUBLISHED") return null;
    const owners = (await this.practices.findOrganization(location.organizationId))!.ownerIds;
    return { chair: this.copy(chair), municipality: location.municipality, postalCode: location.postalCode, hostUsername: this.hostUsernames.get(owners[0] ?? "") ?? null, hostId: owners[0] ?? null, ownedBySearcher: owners.includes(viewerId) };
  }
  async searchPublished({ facilities, excludeOwnerId, limit }: PublishedChairQuery) {
    const found: PublishedChair[] = [];
    for (const chair of this.chairs.values()) {
      const item = await this.published(chair, excludeOwnerId);
      if (!item || item.ownedBySearcher) continue;
      if (!facilities.every((code) => chair.listing.facilities.some((facility) => facility.code === code))) continue;
      found.push(item);
    }
    return found.sort((a, b) => (b.chair.listing.publishedAt?.getTime() ?? 0) - (a.chair.listing.publishedAt?.getTime() ?? 0)).slice(0, limit);
  }
  async findPublished(id: string, viewerId: string) {
    const chair = this.chairs.get(id);
    return chair ? this.published(chair, viewerId) : null;
  }
  async listForReview({ state, toCheck, skip, take }: { state?: ChairListingState; toCheck?: boolean; skip: number; take: number }) {
    const all = [...this.chairs.values()]
      .filter((chair) => (toCheck ? chair.listing.needsCheck : !state || chair.listing.state === state))
      .sort((a, b) => (a.listing.submittedAt?.getTime() ?? 0) - (b.listing.submittedAt?.getTime() ?? 0));
    const items: ChairReviewItem[] = [];
    for (const chair of all.slice(skip, skip + take)) {
      const location = (await this.practices.findLocation(chair.locationId))!;
      const organization = (await this.practices.findOrganization(location.organizationId))!;
      items.push({
        chair: this.copy(chair),
        location,
        organization: { id: organization.id, publicName: organization.publicName, legalName: organization.legalName },
        owners: organization.ownerIds.map((id) => this.practices.people.get(id) ?? { id, firstName: null, lastName: null, name: id, email: `${id}@example.com` }),
      });
    }
    return { items, total: all.length };
  }
}

export class InMemoryUsernamesRepository implements UsernamesRepository {
  readonly records = new Map<string, PublicUsername>();

  async findByUserId(userId: string) {
    const record = this.records.get(userId);
    return record ? PublicUsername.fromPersistence(record.toSnapshot()) : null;
  }
  async isTaken(normalized: string, exceptUserId: string) {
    return [...this.records.values()].some((record) => {
      const snapshot = record.toSnapshot();
      return snapshot.userId !== exceptUserId && (snapshot.normalized === normalized || snapshot.approvedNormalized === normalized);
    });
  }
  async save(record: PublicUsername) {
    this.records.set(record.userId, PublicUsername.fromPersistence(record.toSnapshot()));
  }
}

/** In-memory rentals; ids are "rental-1", "rental-2", … People default to a verified dentist named after their id. */
export class InMemoryRentalsRepository implements RentalsRepository {
  private rentals = new Map<string, ChairRental>();
  private seq = 0;
  locks: string[] = [];
  people = new Map<string, Partial<RentalParty>>();

  constructor(private readonly chairs: InMemoryChairsRepository, private readonly practices: InMemoryPracticesRepository) {}

  private party(id: string): RentalParty {
    return { id, firstName: null, lastName: null, name: `Dr ${id.slice(0, 4)}`, email: `${id.slice(0, 4)}@test.gr`, username: null, verificationStatus: "VERIFIED", ...this.people.get(id) };
  }
  private copy(rental: ChairRental): ChairRental {
    return ChairRental.fromPersistence(rental.toSnapshot());
  }
  async create(props: NewRentalProps) {
    this.seq += 1;
    const rental = ChairRental.fromPersistence({ ...props, id: `rental-${this.seq}` });
    this.rentals.set(rental.id, rental);
    return this.copy(rental);
  }
  async save(rental: ChairRental) {
    this.rentals.set(rental.id, this.copy(rental));
  }
  async findById(id: string) {
    const rental = this.rentals.get(id);
    return rental ? this.copy(rental) : null;
  }
  async findView(id: string): Promise<RentalView | null> {
    const rental = this.rentals.get(id);
    if (!rental) return null;
    const chair = (await this.chairs.findById(rental.chairId))!;
    const location = (await this.practices.findLocation(chair.locationId))!;
    const organization = (await this.practices.findOrganization(location.organizationId))!;
    return {
      rental: this.copy(rental),
      chair: { id: chair.id, code: chair.code },
      rentersInDirectory: chair.listing.rentersInDirectory,
      location: location.toSnapshot(),
      organization: { id: organization.id, publicName: organization.publicName, legalName: organization.legalName },
      owners: organization.ownerIds.map((ownerId) => this.party(ownerId)),
      renter: this.party(rental.renterId),
    };
  }
  async list({ renterId, ownerId, statuses, chairId, skip, take }: RentalListQuery): Promise<Page<RentalView>> {
    const views: RentalView[] = [];
    for (const rental of this.rentals.values()) {
      if (renterId && rental.renterId !== renterId) continue;
      if (chairId && rental.chairId !== chairId) continue;
      if (statuses?.length && !statuses.includes(rental.toSnapshot().status)) continue;
      const view = (await this.findView(rental.id))!;
      if (ownerId && !view.owners.some((owner) => owner.id === ownerId)) continue;
      views.push(view);
    }
    views.sort((a, b) => a.rental.startsAt.getTime() - b.rental.startsAt.getTime());
    return { items: views.slice(skip, skip + take), total: views.length };
  }
  async lockChair(chairId: string) {
    this.locks.push(chairId);
  }
  async openForUser(userId: string, now: Date) {
    const found: ChairRental[] = [];
    for (const rental of this.rentals.values()) {
      const p = rental.toSnapshot();
      if (!["PENDING", "ACCEPTED"].includes(p.status) || p.endsAt <= now) continue;
      const view = (await this.findView(rental.id))!;
      if (p.renterId === userId || view.owners.some((owner) => owner.id === userId)) found.push(this.copy(rental));
    }
    return found.sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime());
  }
  async findOverlapping(chairId: string, startsAt: Date, endsAt: Date, statuses: RentalStatus[]) {
    return [...this.rentals.values()]
      .filter((rental) => rental.chairId === chairId && statuses.includes(rental.toSnapshot().status) && rental.overlaps({ startsAt, endsAt, workWeek: null }, "Europe/Athens"))
      .map((rental) => this.copy(rental));
  }
  async expireStale(now: Date) {
    let count = 0;
    for (const rental of this.rentals.values()) {
      if (rental.toSnapshot().status === "PENDING" && rental.startsAt.getTime() <= now.getTime() && rental.expire()) count += 1;
    }
    return count;
  }
  blocks: { userId: string; side: RentalSide; until: Date; rentalId: string }[] = [];
  async countCancellations(userId: string, side: RentalSide, since: Date) {
    return [...this.rentals.values()].filter((rental) => {
      const r = rental.toSnapshot();
      return r.cancelledById === userId && r.cancelledSide === side && r.cancelledAt !== null && r.cancelledAt >= since;
    }).length;
  }
  async createBlock(block: { userId: string; side: RentalSide; until: Date; rentalId: string }) {
    this.blocks.push(block);
  }
  async blockedUntil(userId: string, side: RentalSide, now: Date) {
    const ends = this.blocks.filter((block) => block.userId === userId && block.side === side && block.until > now).map((block) => block.until.getTime());
    return ends.length ? new Date(Math.max(...ends)) : null;
  }
  async blockedUserIds(side: RentalSide, now: Date) {
    return new Set(this.blocks.filter((block) => block.side === side && block.until > now).map((block) => block.userId));
  }
  async countActive({ chairId, locationId }: { chairId?: string; locationId?: string }, now: Date) {
    let count = 0;
    for (const rental of this.rentals.values()) {
      const { status } = rental.toSnapshot();
      const live = (status === "ACCEPTED" && rental.endsAt.getTime() > now.getTime()) || (status === "PENDING" && rental.startsAt.getTime() > now.getTime());
      if (!live) continue;
      if (chairId && rental.chairId !== chairId) continue;
      if (locationId && (await this.chairs.findById(rental.chairId))?.locationId !== locationId) continue;
      count += 1;
    }
    return count;
  }
}

/** In-memory rental ratings; enforces one rating per side per rental like the database. */
export class InMemoryReviewsRepository implements ReviewsRepository {
  reviews: ReviewProps[] = [];
  async create(props: NewReviewProps, _db?: unknown, now = new Date()) {
    if (this.reviews.some((review) => review.rentalId === props.rentalId && review.subjectRole === props.subjectRole)) throw new Error("unique");
    const review = { ...props, id: `review-${this.reviews.length + 1}`, createdAt: now };
    this.reviews.push(review);
    return { ...review };
  }
  async listForRentals(rentalIds: string[]) {
    return this.reviews.filter((review) => rentalIds.includes(review.rentalId)).map((review) => ({ ...review }));
  }
  async makeVisible(rentalId: string, now: Date) {
    for (const review of this.reviews) if (review.rentalId === rentalId && review.visibleAt > now) review.visibleAt = now;
  }
  async ratings(subjectIds: string[], role: ReviewSubject, now: Date) {
    const result = new Map<string, RatingSummary>();
    for (const id of new Set(subjectIds)) {
      const stars = this.reviews.filter((review) => review.subjectId === id && review.subjectRole === role && review.visibleAt <= now).map((review) => review.stars);
      if (stars.length) result.set(id, { average: Math.round((stars.reduce((a, b) => a + b, 0) / stars.length) * 10) / 10, count: stars.length });
    }
    return result;
  }
}

/** Records notifications instead of storing them; staff are looked up in `staff` (role → user ids). */
export class FakeNotifier {
  sent: { userId: string; type: string; data: Record<string, unknown>; link: string }[] = [];
  staff = new Map<string, string[]>();
  async toUsers(userIds: readonly string[], event: { type: string; data?: Record<string, unknown>; link: string }) {
    for (const userId of new Set(userIds)) this.sent.push({ userId, type: event.type, data: event.data ?? {}, link: event.link });
  }
  async toStaff(roles: readonly string[], event: { type: string; data?: Record<string, unknown>; link: string }, _db?: unknown, exceptUserId?: string) {
    const ids = roles.flatMap((role) => this.staff.get(role) ?? []).filter((id) => id !== exceptUserId);
    await this.toUsers(ids, event);
  }
  typesFor(userId: string) {
    return this.sent.filter((item) => item.userId === userId).map((item) => item.type);
  }
}
