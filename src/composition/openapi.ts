import { z } from "zod";
import { auth } from "@/modules/identity";
import { env } from "@/platform/config/env";
import {
  AdminUserResponse,
  StaffRoleRequest,
  UpdateStatusRequest,
  UpdateVerificationRequest,
} from "@/modules/identity";
import {
  AdminLicenceResponse,
  LicenceDetailsRequest,
  LicenceResponse,
  MyLicenceResponse,
  ReviewLicenceRequest,
} from "@/modules/verification";
import { DentistProfileRequest, DentistProfileResponse, MyDentistProfileResponse } from "@/modules/profiles";
import {
  ClinicNamesRequest,
  ClinicResponse,
  CreateClinicRequest,
  CreateClinicResponse,
  LocationRequest,
  LocationResponse,
  LocationReviewResponse,
  MyPracticeResponse,
  ReviewLocationRequest,
  LocationServiceResponse,
  LocationServicesRequest,
  OpeningHoursRequest,
  OpeningHoursResponse,
  ServiceCatalogResponse,
} from "@/modules/practices";
import {
  ChairResponse,
  PublicChairResponse,
  ChairReviewResponse,
  CreateChairRequest,
  ReviewChairRequest,
  SetChairHoursRequest,
  SetChairRatesRequest,
  SetCommissionRequest,
  CommissionRateResponse,
  CommissionResponse,
  UpdateChairRequest,
  CreateRentalRequest,
  CancelRentalRequest,
  DeclineRentalRequest,
  RateRentalRequest,
  RentalResponse,
  RentalStandingResponse,
} from "@/modules/rent-a-chair";
import { NotificationResponse, UnreadCountResponse, NOTIFICATION_TYPE_NAMES } from "@/modules/notifications";
import { AppointmentResponse, AvailabilityResponse, BookAppointmentRequest, CancelAppointmentRequest, NextTimesResponse, TimeOffRequest, TimeOffResponse, CreateReviewRequest, ReplyReviewRequest, ModerateReviewRequest, HideReviewRequest, ReviewResponse, PublicReviewResponse, RatingSummaryResponse, StaffCancelRequest, StaffAppointmentResponse, AppointmentHistoryResponse, PhoneRequest, PhoneResponse, RescheduleRequest } from "@/modules/appointments";
import { AreasResponse, DentistCardResponse, MapPinResponse, PublicDentistResponse } from "@/modules/directory";
import { LocateAddressRequest, LocatedAddressResponse, MapPointResponse, SetPinRequest } from "@/modules/practices";
import { MyUsernameResponse, UsernameRequest, UsernameResponse } from "@/modules/identity";
import { CloseMyAccountRequest, MeResponse, UpdateMyLocaleRequest, UpdateMyNameRequest } from "@/modules/identity";
import { MAX_PAGE_SIZE, DEFAULT_PAGE_SIZE } from "@/platform/validation/pagination";
import { CHAIR_LISTING_STATES, CHAIR_RATE_UNITS } from "@/modules/rent-a-chair";
import { USERNAME_PROBLEMS, USERNAME_STATES } from "@/modules/identity";
import { LICENCE_STATUSES } from "@/modules/verification";
import { PREMISES_REVIEW_STATES } from "@/modules/practices";
import { ACCOUNT_TYPES, PLATFORM_ROLES, USER_STATUSES } from "@/modules/identity";

/**
 * The OpenAPI document shown at /api/docs (Swagger).
 * Better Auth describes its own endpoints; our /api/v1 endpoints are described here from the same Zod DTOs
 * the controllers validate with, so the docs cannot drift from the code.
 * When you add a route in pages/api/v1, add it to V1_PATHS below (a unit test checks they match).
 */

type JsonObject = Record<string, unknown>;

/** Better Auth endpoints this project uses (everything else, e.g. social login, is left out). */
const AUTH_ENDPOINTS: ReadonlyArray<{ path: string; tag: "Auth" | "Sessions" | "Password"; methods?: string[] }> = [
  { path: "/sign-up/email", tag: "Auth" },
  { path: "/sign-in/email", tag: "Auth" },
  { path: "/sign-out", tag: "Auth" },
  { path: "/send-verification-email", tag: "Auth" },
  { path: "/verify-email", tag: "Auth" },
  { path: "/get-session", tag: "Sessions", methods: ["get"] },
  { path: "/list-sessions", tag: "Sessions" },
  { path: "/revoke-session", tag: "Sessions" },
  { path: "/revoke-other-sessions", tag: "Sessions" },
  { path: "/revoke-sessions", tag: "Sessions" },
  { path: "/request-password-reset", tag: "Password" },
  { path: "/reset-password", tag: "Password" },
  { path: "/change-password", tag: "Password" },
];

/** JSON schema of a DTO; request bodies with defaults use "input", so fields with a default are shown as optional. */
const schema = (dto: z.ZodType, io: "input" | "output" = "output"): JsonObject => z.toJSONSchema(dto, { io }) as JsonObject;

/** A path parameter `id` (UUID). */
const idParam = (description: string): JsonObject => ({ name: "id", in: "path", required: true, description, schema: { type: "string", format: "uuid" } });

/** A paginated list: { data: T[], meta: { page, limit, total, totalPages } }. */
const pageOf = (item: JsonObject): JsonObject => ({
  type: "object",
  properties: {
    data: { type: "array", items: item },
    meta: { type: "object", properties: { page: { type: "integer" }, limit: { type: "integer" }, total: { type: "integer" }, totalPages: { type: "integer" } } },
  },
});

const ErrorResponse: JsonObject = {
  type: "object",
  properties: {
    error: {
      type: "object",
      properties: {
        code: { type: "string", example: "FORBIDDEN" },
        message: { type: "string" },
        details: {},
      },
      required: ["code", "message"],
    },
  },
  required: ["error"],
};

const json = (body: JsonObject) => ({ "application/json": { schema: body } });
const dataOf = (body: JsonObject): JsonObject => ({ type: "object", properties: { data: body }, required: ["data"] });
const errors = (...codes: number[]) =>
  Object.fromEntries(
    codes.map((code) => [
      String(code),
      {
        description:
          {
            400: "Invalid input",
            401: "Not signed in, or the account can no longer sign in",
            403: "Missing permission, or limited access (PENDING / RESTRICTED account)",
            404: "Not found",
            405: "Method not allowed",
            409: "Conflict",
          }[code] ?? "Error",
        content: json({ $ref: "#/components/schemas/Error" }),
      },
    ]),
  );

const userIdParam = { name: "id", in: "path", required: true, description: "User id (UUID)", schema: { type: "string", format: "uuid" } };
const roleParam = { name: "role", in: "path", required: true, schema: { type: "string", enum: [...PLATFORM_ROLES] } };
const signedIn = [{ bearerAuth: [] }, { sessionCookie: [] }];
const staff = (permission: string) => `Staff only. Needs an ACTIVE account with the **${permission}** permission.`;

/** Our /api/v1 endpoints. Keys must match the route files in pages/api/v1. */
export const V1_PATHS: Record<string, JsonObject> = {
  "/api/v1/health": {
    get: {
      tags: ["System"],
      summary: "Health check",
      security: [],
      responses: { "200": { description: "API is running", content: json(dataOf({ type: "object", properties: { status: { type: "string", example: "ok" } } })) } },
    },
  },
  "/api/v1/jobs/run": {
    get: {
      tags: ["Scheduled jobs"],
      summary: "All scheduled jobs",
      description: "Runs every job below, in order: reminders, day-summaries, review-invites, erase-accounts, notification-emails. Call it every 5 minutes. For a scheduler (e.g. Vercel Cron): `Authorization: Bearer <CRON_SECRET>`. Safe to call as often as you like. `?now=` (ISO time) runs it as if it were then (not in production). Returns each job's result; a failed job has `ok: false` (details in the log). 401 wrong secret; 503 CRON_SECRET not set.",
      security: [{ cronSecret: [] }],
      parameters: [{ name: "now", in: "query", required: false, schema: { type: "string", format: "date-time" } }],
      responses: { "200": { description: "Results", content: json(dataOf({ type: "array", items: { $ref: "#/components/schemas/JobResult" } })) }, ...errors(400, 401, 503) },
    },
    post: {
      tags: ["Scheduled jobs"],
      summary: "All scheduled jobs",
      description: "Runs every job below, in order: reminders, day-summaries, review-invites, erase-accounts, notification-emails. Call it every 5 minutes. For a scheduler (e.g. Vercel Cron): `Authorization: Bearer <CRON_SECRET>`. Safe to call as often as you like. `?now=` (ISO time) runs it as if it were then (not in production). Returns each job's result; a failed job has `ok: false` (details in the log). 401 wrong secret; 503 CRON_SECRET not set.",
      security: [{ cronSecret: [] }],
      parameters: [{ name: "now", in: "query", required: false, schema: { type: "string", format: "date-time" } }],
      responses: { "200": { description: "Results", content: json(dataOf({ type: "array", items: { $ref: "#/components/schemas/JobResult" } })) }, ...errors(400, 401, 503) },
    },
  },
  "/api/v1/jobs/reminders": {
    get: {
      tags: ["Scheduled jobs"],
      summary: "Appointment reminders",
      description: "Patients' reminders 24 hours and 2 hours before a confirmed visit (each once). For a scheduler (e.g. Vercel Cron): `Authorization: Bearer <CRON_SECRET>`. Safe to call as often as you like. `?now=` (ISO time) runs it as if it were then (not in production). Returns each job's result; a failed job has `ok: false` (details in the log). 401 wrong secret; 503 CRON_SECRET not set.",
      security: [{ cronSecret: [] }],
      parameters: [{ name: "now", in: "query", required: false, schema: { type: "string", format: "date-time" } }],
      responses: { "200": { description: "Results", content: json(dataOf({ type: "array", items: { $ref: "#/components/schemas/JobResult" } })) }, ...errors(400, 401, 503) },
    },
    post: {
      tags: ["Scheduled jobs"],
      summary: "Appointment reminders",
      description: "Patients' reminders 24 hours and 2 hours before a confirmed visit (each once). For a scheduler (e.g. Vercel Cron): `Authorization: Bearer <CRON_SECRET>`. Safe to call as often as you like. `?now=` (ISO time) runs it as if it were then (not in production). Returns each job's result; a failed job has `ok: false` (details in the log). 401 wrong secret; 503 CRON_SECRET not set.",
      security: [{ cronSecret: [] }],
      parameters: [{ name: "now", in: "query", required: false, schema: { type: "string", format: "date-time" } }],
      responses: { "200": { description: "Results", content: json(dataOf({ type: "array", items: { $ref: "#/components/schemas/JobResult" } })) }, ...errors(400, 401, 503) },
    },
  },
  "/api/v1/jobs/day-summaries": {
    get: {
      tags: ["Scheduled jobs"],
      summary: "Dentists' morning summaries",
      description: "From 07:00 Greek time, one summary of the day's visits per dentist (once a day). For a scheduler (e.g. Vercel Cron): `Authorization: Bearer <CRON_SECRET>`. Safe to call as often as you like. `?now=` (ISO time) runs it as if it were then (not in production). Returns each job's result; a failed job has `ok: false` (details in the log). 401 wrong secret; 503 CRON_SECRET not set.",
      security: [{ cronSecret: [] }],
      parameters: [{ name: "now", in: "query", required: false, schema: { type: "string", format: "date-time" } }],
      responses: { "200": { description: "Results", content: json(dataOf({ type: "array", items: { $ref: "#/components/schemas/JobResult" } })) }, ...errors(400, 401, 503) },
    },
    post: {
      tags: ["Scheduled jobs"],
      summary: "Dentists' morning summaries",
      description: "From 07:00 Greek time, one summary of the day's visits per dentist (once a day). For a scheduler (e.g. Vercel Cron): `Authorization: Bearer <CRON_SECRET>`. Safe to call as often as you like. `?now=` (ISO time) runs it as if it were then (not in production). Returns each job's result; a failed job has `ok: false` (details in the log). 401 wrong secret; 503 CRON_SECRET not set.",
      security: [{ cronSecret: [] }],
      parameters: [{ name: "now", in: "query", required: false, schema: { type: "string", format: "date-time" } }],
      responses: { "200": { description: "Results", content: json(dataOf({ type: "array", items: { $ref: "#/components/schemas/JobResult" } })) }, ...errors(400, 401, 503) },
    },
  },
  "/api/v1/jobs/review-invites": {
    get: {
      tags: ["Scheduled jobs"],
      summary: "Review invitations",
      description: "From 10:00 the day after a completed visit without a review (visits of the last 7 days, once each). For a scheduler (e.g. Vercel Cron): `Authorization: Bearer <CRON_SECRET>`. Safe to call as often as you like. `?now=` (ISO time) runs it as if it were then (not in production). Returns each job's result; a failed job has `ok: false` (details in the log). 401 wrong secret; 503 CRON_SECRET not set.",
      security: [{ cronSecret: [] }],
      parameters: [{ name: "now", in: "query", required: false, schema: { type: "string", format: "date-time" } }],
      responses: { "200": { description: "Results", content: json(dataOf({ type: "array", items: { $ref: "#/components/schemas/JobResult" } })) }, ...errors(400, 401, 503) },
    },
    post: {
      tags: ["Scheduled jobs"],
      summary: "Review invitations",
      description: "From 10:00 the day after a completed visit without a review (visits of the last 7 days, once each). For a scheduler (e.g. Vercel Cron): `Authorization: Bearer <CRON_SECRET>`. Safe to call as often as you like. `?now=` (ISO time) runs it as if it were then (not in production). Returns each job's result; a failed job has `ok: false` (details in the log). 401 wrong secret; 503 CRON_SECRET not set.",
      security: [{ cronSecret: [] }],
      parameters: [{ name: "now", in: "query", required: false, schema: { type: "string", format: "date-time" } }],
      responses: { "200": { description: "Results", content: json(dataOf({ type: "array", items: { $ref: "#/components/schemas/JobResult" } })) }, ...errors(400, 401, 503) },
    },
  },
  "/api/v1/jobs/erase-accounts": {
    get: {
      tags: ["Scheduled jobs"],
      summary: "Erase closed accounts",
      description: "Personal data of accounts closed at least 30 days ago. For a scheduler (e.g. Vercel Cron): `Authorization: Bearer <CRON_SECRET>`. Safe to call as often as you like. `?now=` (ISO time) runs it as if it were then (not in production). Returns each job's result; a failed job has `ok: false` (details in the log). 401 wrong secret; 503 CRON_SECRET not set.",
      security: [{ cronSecret: [] }],
      parameters: [{ name: "now", in: "query", required: false, schema: { type: "string", format: "date-time" } }],
      responses: { "200": { description: "Results", content: json(dataOf({ type: "array", items: { $ref: "#/components/schemas/JobResult" } })) }, ...errors(400, 401, 503) },
    },
    post: {
      tags: ["Scheduled jobs"],
      summary: "Erase closed accounts",
      description: "Personal data of accounts closed at least 30 days ago. For a scheduler (e.g. Vercel Cron): `Authorization: Bearer <CRON_SECRET>`. Safe to call as often as you like. `?now=` (ISO time) runs it as if it were then (not in production). Returns each job's result; a failed job has `ok: false` (details in the log). 401 wrong secret; 503 CRON_SECRET not set.",
      security: [{ cronSecret: [] }],
      parameters: [{ name: "now", in: "query", required: false, schema: { type: "string", format: "date-time" } }],
      responses: { "200": { description: "Results", content: json(dataOf({ type: "array", items: { $ref: "#/components/schemas/JobResult" } })) }, ...errors(400, 401, 503) },
    },
  },
  "/api/v1/jobs/notification-emails": {
    get: {
      tags: ["Scheduled jobs"],
      summary: "Notification emails",
      description: "Sends the waiting notification emails when NOTIFICATION_EMAILS=true (otherwise `count` is null). For a scheduler (e.g. Vercel Cron): `Authorization: Bearer <CRON_SECRET>`. Safe to call as often as you like. `?now=` (ISO time) runs it as if it were then (not in production). Returns each job's result; a failed job has `ok: false` (details in the log). 401 wrong secret; 503 CRON_SECRET not set.",
      security: [{ cronSecret: [] }],
      parameters: [{ name: "now", in: "query", required: false, schema: { type: "string", format: "date-time" } }],
      responses: { "200": { description: "Results", content: json(dataOf({ type: "array", items: { $ref: "#/components/schemas/JobResult" } })) }, ...errors(400, 401, 503) },
    },
    post: {
      tags: ["Scheduled jobs"],
      summary: "Notification emails",
      description: "Sends the waiting notification emails when NOTIFICATION_EMAILS=true (otherwise `count` is null). For a scheduler (e.g. Vercel Cron): `Authorization: Bearer <CRON_SECRET>`. Safe to call as often as you like. `?now=` (ISO time) runs it as if it were then (not in production). Returns each job's result; a failed job has `ok: false` (details in the log). 401 wrong secret; 503 CRON_SECRET not set.",
      security: [{ cronSecret: [] }],
      parameters: [{ name: "now", in: "query", required: false, schema: { type: "string", format: "date-time" } }],
      responses: { "200": { description: "Results", content: json(dataOf({ type: "array", items: { $ref: "#/components/schemas/JobResult" } })) }, ...errors(400, 401, 503) },
    },
  },
  "/api/v1/users/me": {
    get: {
      tags: ["My account"],
      summary: "Who is signed in",
      description:
        "The signed-in user: account type, status, verification, staff roles and permissions. Also works for PENDING and RESTRICTED accounts (`limitedAccess: true`).",
      security: signedIn,
      responses: { "200": { description: "The signed-in user", content: json(dataOf({ $ref: "#/components/schemas/Me" })) }, ...errors(401) },
    },
  },
  "/api/v1/users/me/export": {
    get: {
      tags: ["My account"],
      summary: "Download my data",
      description: "Everything kept about the signed-in user (account, profile, licences, phone, appointments, reviews, rentals, practices, notifications, activity) as one JSON file (`Content-Disposition: attachment`). Other people appear only as far as the user's own records need them, without their contact details.",
      security: signedIn,
      responses: { "200": { description: "The JSON file", content: { "application/json": { schema: { type: "object" } } } }, ...errors(401) },
    },
  },
  "/api/v1/users/me/closure": {
    post: {
      tags: ["My account"],
      summary: "Close my account",
      description: "With the password: the account goes to CLOSURE_PENDING at once (every session ends, sign-in stops), upcoming appointments and chair rentals are cancelled (the other side is told; `meta` says how many), and the personal data is erased after 30 days (`data.erasureAfter`). Support can reopen it before then. 400 `WRONG_PASSWORD`; 403 for staff accounts; 422 when it is already closing.",
      security: signedIn,
      requestBody: { required: true, content: json({ $ref: "#/components/schemas/CloseMyAccountRequest" }) },
      responses: { "200": { description: "`{ erasureAfter }`", content: json(dataOf({ type: "object", properties: { erasureAfter: { type: "string", format: "date-time" } } })) }, ...errors(400, 401, 403, 422) },
    },
  },
  "/api/v1/users/me/name": {
    patch: {
      tags: ["My account"],
      summary: "Change my name (patient)",
      description: "Patients correct their first and last name (1–80 characters each); `name` becomes \"First Last\". Professionals cannot (403): their name is checked against their licence. Optional `nameLatin`: the name in Latin characters for the English website (no Greek letters); left out = unchanged, empty = made from the Greek name by ELOT 743.",
      security: signedIn,
      requestBody: { required: true, content: json({ $ref: "#/components/schemas/UpdateMyNameRequest" }) },
      responses: { "200": { description: "The signed-in user", content: json(dataOf({ $ref: "#/components/schemas/Me" })) }, ...errors(400, 401, 403) },
    },
  },
  "/api/v1/users/me/locale": {
    put: {
      tags: ["My account"],
      summary: "Set my language",
      description: "The language the user reads the platform in (`el` or `en`); emails are written in it. The website sends it at sign-in and when the user switches language. Allowed for PENDING and RESTRICTED users too. New accounts take the `locale` sent at sign-up (default `el`).",
      security: signedIn,
      requestBody: { required: true, content: json({ $ref: "#/components/schemas/UpdateMyLocaleRequest" }) },
      responses: { "200": { description: "The signed-in user", content: json(dataOf({ $ref: "#/components/schemas/Me" })) }, ...errors(400, 401) },
    },
  },
  "/api/v1/users": {
    get: {
      tags: ["Admin – users"],
      summary: "List users",
      description: `${staff("users.read")} Newest first. \`q\`: part of the name or email (2+ characters, any case).`,
      security: signedIn,
      parameters: [
        { name: "q", in: "query", schema: { type: "string", minLength: 2, maxLength: 100 } },
        { name: "accountType", in: "query", schema: { type: "string", enum: [...ACCOUNT_TYPES] } },
        { name: "status", in: "query", schema: { type: "string", enum: [...USER_STATUSES] } },
        { name: "page", in: "query", schema: { type: "integer", minimum: 1, default: 1 } },
        { name: "limit", in: "query", schema: { type: "integer", minimum: 1, maximum: MAX_PAGE_SIZE, default: DEFAULT_PAGE_SIZE } },
      ],
      responses: {
        "200": {
          description: "One page of users",
          content: json({
            type: "object",
            properties: {
              data: { type: "array", items: { $ref: "#/components/schemas/AdminUser" } },
              meta: {
                type: "object",
                properties: { page: { type: "integer" }, limit: { type: "integer" }, total: { type: "integer" }, totalPages: { type: "integer" } },
              },
            },
          }),
        },
        ...errors(400, 401, 403),
      },
    },
  },
  "/api/v1/users/{id}": {
    get: {
      tags: ["Admin – users"],
      summary: "Get one user",
      description: staff("users.read"),
      security: signedIn,
      parameters: [userIdParam],
      responses: { "200": { description: "The user", content: json(dataOf({ $ref: "#/components/schemas/AdminUser" })) }, ...errors(400, 401, 403, 404) },
    },
    delete: {
      tags: ["Admin – users"],
      summary: "Delete a user permanently",
      description: `${staff("staff.manage")} Cannot be undone; sessions and credentials are removed too.`,
      security: signedIn,
      parameters: [userIdParam],
      responses: {
        "200": { description: "Deleted", content: json(dataOf({ type: "object", properties: { deleted: { type: "boolean", example: true } } })) },
        ...errors(400, 401, 403, 404),
      },
    },
  },
  "/api/v1/users/{id}/status": {
    patch: {
      tags: ["Admin – users"],
      summary: "Change account status",
      description:
        `${staff("users.manage")} Allowed changes: PENDING → ACTIVE/SUSPENDED/CLOSURE_PENDING; ACTIVE → RESTRICTED/SUSPENDED/CLOSURE_PENDING; ` +
        "RESTRICTED → ACTIVE/SUSPENDED/CLOSURE_PENDING; SUSPENDED → ACTIVE/RESTRICTED/CLOSURE_PENDING; CLOSURE_PENDING → ACTIVE/CLOSED. " +
        "Suspending or closing ends all the user's sessions and cancels their upcoming appointments (as patient or dentist; " +
        "the other side is told), ends their chair rentals not ended yet (as renter or owner; never counted as anyone's cancellation) " +
        "and closes their waiting rental requests; `meta.appointmentsCancelled`, `meta.rentalsCancelled`, `meta.rentalRequestsClosed` say how many. " +
        "Their chairs disappear from Find a chair. Reactivating does not bring any of this back. " +
        "Staff cannot change their own status.",
      security: signedIn,
      parameters: [userIdParam],
      requestBody: { required: true, content: json({ $ref: "#/components/schemas/UpdateStatusRequest" }) },
      responses: { "200": { description: "Updated user", content: json(dataOf({ $ref: "#/components/schemas/AdminUser" })) }, ...errors(400, 401, 403, 404) },
    },
  },
  "/api/v1/users/{id}/verification": {
    patch: {
      tags: ["Admin – users"],
      summary: "Set licence verification result",
      description: `${staff("verification.review")} Only for dentists and dental technicians.`,
      security: signedIn,
      parameters: [userIdParam],
      requestBody: { required: true, content: json({ $ref: "#/components/schemas/UpdateVerificationRequest" }) },
      responses: { "200": { description: "Updated user", content: json(dataOf({ $ref: "#/components/schemas/AdminUser" })) }, ...errors(400, 401, 403, 404) },
    },
  },
  "/api/v1/users/{id}/staff-roles": {
    post: {
      tags: ["Admin – staff roles"],
      summary: "Give a staff role",
      description: staff("staff.manage"),
      security: signedIn,
      parameters: [userIdParam],
      requestBody: { required: true, content: json({ $ref: "#/components/schemas/StaffRoleRequest" }) },
      responses: { "201": { description: "Role given", content: json(dataOf({ $ref: "#/components/schemas/AdminUser" })) }, ...errors(400, 401, 403, 404, 409) },
    },
  },
  "/api/v1/users/me/licence": {
    get: {
      tags: ["My account"],
      summary: "My licence details",
      description: "Dentists and dental technicians: the newest licence submission and its review result. `required` is false for other account types. Allowed for PENDING and RESTRICTED accounts too.",
      security: signedIn,
      responses: { "200": { description: "My licence (or null)", content: json(dataOf({ $ref: "#/components/schemas/MyLicence" })) }, ...errors(401) },
    },
    put: {
      tags: ["My account"],
      summary: "Submit or correct my licence details",
      description: [
        "Dentists and dental technicians only (403 `LICENCE_NOT_REQUIRED` otherwise).",
        "No licence yet, or the last one was rejected: a new PENDING submission. Still PENDING: the details are corrected.",
        "Already VERIFIED: 409 `LICENCE_ALREADY_VERIFIED`. Allowed for PENDING accounts, so the website can save it right after registration.",
      ].join(" "),
      security: signedIn,
      requestBody: { required: true, content: json({ $ref: "#/components/schemas/LicenceDetailsRequest" }) },
      responses: { "200": { description: "The licence", content: json(dataOf({ $ref: "#/components/schemas/Licence" })) }, ...errors(400, 401, 403, 409) },
    },
  },
  "/api/v1/usernames/check": {
    post: {
      tags: ["My account"],
      summary: "Check a username before signing up",
      description: `Public, for the registration form: the same rules as choosing a username, against the first and last name given (400 \`USERNAME_INVALID\`, \`details.reason\`: ${USERNAME_PROBLEMS.join(", ")}; 409 \`USERNAME_TAKEN\`). The website then signs up and sets the name (PUT /api/v1/users/me/username), which is public at once.`,
      security: [],
      requestBody: {
        required: true,
        content: json({ type: "object", required: ["username"], properties: { username: { type: "string" }, firstName: { type: "string" }, lastName: { type: "string" } } }),
      },
      responses: {
        "200": { description: "Allowed and free", content: json(dataOf({ type: "object", properties: { available: { type: "boolean", enum: [true] } } })) },
        "409": { description: "Taken", content: json({ $ref: "#/components/schemas/Error" }) },
        ...errors(400),
      },
    },
  },
  "/api/v1/users/me/username": {
    get: {
      tags: ["My account"],
      summary: "My public username",
      description: "The username shown instead of the private name in Marketplace and Rent a Chair. `username` is null for an account that has not chosen one yet. Not for staff accounts.",
      security: signedIn,
      responses: { "200": { description: "My username", content: json(dataOf({ $ref: "#/components/schemas/MyUsername" })) }, ...errors(401, 403) },
    },
    put: {
      tags: ["My account"],
      summary: "Choose or change my username",
      description: `3–30 Latin letters, digits and single . _ - ; starts with a letter; not the account's real first or last name (also in Greek), no staff-like words, phone numbers or links (400 \`USERNAME_INVALID\`, \`details.reason\`: ${USERNAME_PROBLEMS.join(", ")}). 409 \`USERNAME_TAKEN\` when another account has it (case-insensitive). Chosen at sign-up; public at once, no staff approval (25 Dec 2026).`,
      security: signedIn,
      requestBody: { required: true, content: json({ $ref: "#/components/schemas/UsernameRequest" }) },
      responses: { "200": { description: "My username", content: json(dataOf({ $ref: "#/components/schemas/Username" })) }, ...errors(400, 401, 403, 409) },
    },
  },
  "/api/v1/users/me/dentist-profile": {
    get: {
      tags: ["My account"],
      summary: "My dentist profile",
      description: "Dentist accounts only (403 `PROFILE_NOT_AVAILABLE` otherwise). `profile` is null before the first save; `suggestedDisplayName` comes from the account's first and last name. Allowed for PENDING and RESTRICTED accounts too.",
      security: signedIn,
      responses: { "200": { description: "My profile (or null)", content: json(dataOf({ $ref: "#/components/schemas/MyDentistProfile" })) }, ...errors(401, 403) },
    },
    put: {
      tags: ["My account"],
      summary: "Save my dentist profile",
      description: "Sends the whole profile each time; the first save creates it. `phone` empty or null removes it; `languages` are ISO 639-1 codes from the list. `displayNameLatin` (no Greek letters) and `biographyEn` are optional: empty = the English website shows the name in Latin characters made by ELOT 743, and the Greek biography.",
      security: signedIn,
      requestBody: { required: true, content: json({ $ref: "#/components/schemas/DentistProfileRequest" }) },
      responses: { "200": { description: "The saved profile", content: json(dataOf({ $ref: "#/components/schemas/DentistProfile" })) }, ...errors(400, 401, 403) },
    },
  },
  "/api/v1/practices/mine": {
    get: {
      tags: ["Practices"],
      summary: "My practices",
      description: "Every practice of the signed-in dentist: clinics they own, practices they work at, and their requests (except withdrawn ones).",
      security: signedIn,
      responses: { "200": { description: "My practices", content: json(dataOf({ type: "array", items: { $ref: "#/components/schemas/MyPractice" } })) }, ...errors(401, 403) },
    },
  },
  "/api/v1/clinics": {
    post: {
      tags: ["Practices"],
      summary: "Create my clinic",
      description: "Dentists with a VERIFIED licence (403 `PROFESSIONAL_NOT_VERIFIED`). The creator becomes the owner; the address starts PENDING and is public only after an admin approves the premises.",
      security: signedIn,
      requestBody: { required: true, content: json({ $ref: "#/components/schemas/CreateClinicRequest" }) },
      responses: { "201": { description: "The clinic and its first address", content: json(dataOf({ $ref: "#/components/schemas/CreateClinic" })) }, ...errors(400, 401, 403) },
    },
  },
  "/api/v1/clinics/{id}": {
    patch: {
      tags: ["Practices"],
      summary: "Rename my clinic",
      description: "Owner only. Changing the names does not send the addresses back to review. `publicNameLatin`: the name on the English website (left out = unchanged, empty = made from publicName).",
      security: signedIn,
      parameters: [idParam("Clinic id (UUID)")],
      requestBody: { required: true, content: json({ $ref: "#/components/schemas/ClinicNamesRequest" }) },
      responses: { "200": { description: "The clinic", content: json(dataOf({ $ref: "#/components/schemas/Clinic" })) }, ...errors(400, 401, 403, 404) },
    },
    delete: {
      tags: ["Practices"],
      summary: "Delete my clinic",
      description: "Owner only. Deletes the clinic with all its addresses, for good. Only when no address has appointments, rented chairs or chairs: delete the chairs first (`409 LOCATION_IN_USE` (`details.blockers`: APPOINTMENTS, CHAIR_RENTALS, CHAIRS; `details.locationId`)). To only hide it, deactivate it instead.",
      security: signedIn,
      parameters: [idParam("Clinic id (UUID)")],
      responses: { "204": { description: "Deleted" }, ...errors(401, 403, 404, 409) },
    },
  },
  "/api/v1/clinics/{id}/deactivate": {
    post: {
      tags: ["Practices"],
      summary: "Take my clinic off public view",
      description: "Owner only (a valid licence is not needed). Deactivates every address of the clinic: their chairs leave Find a chair. Nothing changes if any address has appointments with patients or rented chairs (`409 LOCATION_IN_USE` (`details.blockers`: APPOINTMENTS, CHAIR_RENTALS, CHAIRS; `details.locationId`)). Everything stays and can be turned on again.",
      security: signedIn,
      parameters: [idParam("Clinic id (UUID)")],
      responses: { "200": { description: "The clinic's addresses", content: json(dataOf({ type: "array", items: { $ref: "#/components/schemas/Location" } })) }, ...errors(401, 403, 404, 409) },
    },
  },
  "/api/v1/clinics/{id}/reactivate": {
    post: {
      tags: ["Practices"],
      summary: "Show my clinic again",
      description: "Verified owner only. Turns every address of the clinic on again; each is public once its premises are approved.",
      security: signedIn,
      parameters: [idParam("Clinic id (UUID)")],
      responses: { "200": { description: "The clinic's addresses", content: json(dataOf({ type: "array", items: { $ref: "#/components/schemas/Location" } })) }, ...errors(401, 403, 404) },
    },
  },
  "/api/v1/clinics/{id}/locations": {
    post: {
      tags: ["Practices"],
      summary: "Add another address to my clinic",
      description: "Owner only. The new address starts PENDING.",
      security: signedIn,
      parameters: [idParam("Clinic id (UUID)")],
      requestBody: { required: true, content: json({ $ref: "#/components/schemas/LocationRequest" }) },
      responses: { "201": { description: "The address", content: json(dataOf({ $ref: "#/components/schemas/Location" })) }, ...errors(400, 401, 403, 404) },
    },
  },
  "/api/v1/locations/{id}": {
    patch: {
      tags: ["Practices"],
      summary: "Edit an address of my clinic",
      description: "Owner only. Changing the address lines, postal code or municipality (or editing a rejected address) sends it back to PENDING review; `meta.backToReview` says so. Label and phone changes do not.",
      security: signedIn,
      parameters: [idParam("Address id (UUID)")],
      requestBody: { required: true, content: json({ $ref: "#/components/schemas/LocationRequest" }) },
      responses: { "200": { description: "The address", content: json(dataOf({ $ref: "#/components/schemas/Location" })) }, ...errors(400, 401, 403, 404) },
    },
    delete: {
      tags: ["Practices"],
      summary: "Delete an address of my clinic",
      description: "Owner only. Deletes the address for good. Only when it has no appointments, rented chairs or chairs (`409 LOCATION_IN_USE` (`details.blockers`: APPOINTMENTS, CHAIR_RENTALS, CHAIRS; `details.locationId`)). The clinic's only address cannot be deleted: delete the clinic instead (`409 LAST_LOCATION`).",
      security: signedIn,
      parameters: [idParam("Address id (UUID)")],
      responses: { "204": { description: "Deleted" }, ...errors(401, 403, 404, 409) },
    },
  },
  "/api/v1/locations/locate": {
    post: {
      tags: ["Practices"],
      summary: "Find a typed address on the map",
      description: "Verified dentist. For the address form: finds the address on OpenStreetMap before it is saved, so the owner checks the pin and moves it if needed; the form then sends `pin` with the address (source AUTO, or OWNER when moved). `municipality`: the area's Greek name as the map knows it (null if unknown), for the form to suggest. 422 `LOCATION_NOT_FOUND_ON_MAP` when not found in Greece.",
      security: signedIn,
      requestBody: { required: true, content: json({ $ref: "#/components/schemas/LocateAddressRequest" }) },
      responses: { "200": { description: "The point", content: json(dataOf({ $ref: "#/components/schemas/LocatedAddress" })) }, "422": { description: "Not found on the map", content: json({ $ref: "#/components/schemas/Error" }) }, ...errors(400, 401, 403) },
    },
  },
  "/api/v1/locations/{id}/pin": {
    put: {
      tags: ["Practices"],
      summary: "Place the address on the map",
      description: "Owner only (verified). The point patients see in Find a dentist, e.g. the entrance. Must be inside Greece (400 `LOCATION_PIN_INVALID`). Kept until the address changes; no new premises review. New and moved addresses are found on the map automatically when possible (`pin.source` AUTO).",
      security: signedIn,
      parameters: [idParam("Address id (UUID)")],
      requestBody: { required: true, content: json({ $ref: "#/components/schemas/SetPinRequest" }) },
      responses: { "200": { description: "The address with its point", content: json(dataOf({ $ref: "#/components/schemas/Location" })) }, ...errors(400, 401, 403, 404) },
    },
  },
  "/api/v1/locations/{id}/pin/locate": {
    post: {
      tags: ["Practices"],
      summary: "Find the address on the map again",
      description: "Owner only (verified). Looks the address up on OpenStreetMap and replaces the point (also one the owner placed). 422 `LOCATION_NOT_FOUND_ON_MAP` when it is not found: place it by hand.",
      security: signedIn,
      parameters: [idParam("Address id (UUID)")],
      responses: { "200": { description: "The address with its point", content: json(dataOf({ $ref: "#/components/schemas/Location" })) }, "422": { description: "Not found on the map", content: json({ $ref: "#/components/schemas/Error" }) }, ...errors(401, 403, 404) },
    },
  },
  "/api/v1/locations/{id}/hours": {
    get: {
      tags: ["Practices"],
      summary: "Patient hours of an address",
      description: "Clinic owner. When the dentist sees his own patients, in the address's own timezone; days not listed are closed. Chairs for rent have their own hours (`/chairs/{id}/hours`).",
      security: signedIn,
      parameters: [idParam("Location id (UUID)")],
      responses: { "200": { description: "The week", content: json(dataOf({ $ref: "#/components/schemas/OpeningHours" })) }, ...errors(401, 403, 404) },
    },
    put: {
      tags: ["Practices"],
      summary: "Set the patient hours",
      description: "Clinic owner (verified). Replaces the whole week: per weekday (1 = Monday … 7 = Sunday) up to 2 intervals, HH:MM in 5-minute steps, closing after opening, no overlap (e.g. 09:00–14:00 and 17:00–21:00). Holidays and exceptions are not supported yet. Does not send the address back to review. 400 `OPENING_HOURS_INVALID` (`details.reason`: WEEKDAY, DUPLICATE_DAY, TOO_MANY_INTERVALS, TIME, STEP, ORDER, OVERLAP; `details.weekday`).",
      security: signedIn,
      parameters: [idParam("Location id (UUID)")],
      requestBody: { required: true, content: json({ $ref: "#/components/schemas/OpeningHoursRequest" }) },
      responses: { "200": { description: "The saved week", content: json(dataOf({ $ref: "#/components/schemas/OpeningHours" })) }, ...errors(400, 401, 403, 404) },
    },
  },
  "/api/v1/locations/{id}/services": {
    get: {
      tags: ["Practices"],
      summary: "Services of an address",
      description: "Clinic owner. In display order.",
      security: signedIn,
      parameters: [idParam("Location id (UUID)")],
      responses: { "200": { description: "Services", content: json(dataOf({ type: "array", items: { $ref: "#/components/schemas/LocationService" } })) }, ...errors(401, 403, 404) },
    },
    put: {
      tags: ["Practices"],
      summary: "Set the services",
      description: "Clinic owner (verified). Replaces the whole list (max 40), in display order. Each service is a catalogue `code` or a `customName` (2–80 characters), with a duration of 5–480 minutes in 5-minute steps, an optional price from (cents) and `priceVisibility` (who sees the price in Find a dentist: PUBLIC everyone, SIGNED_IN signed-in users only, HIDDEN nobody; default PUBLIC). 400 `LOCATION_SERVICES_INVALID` (`details.reason`: TOO_MANY, NAME, DUPLICATE, DURATION, PRICE; `details.index`).",
      security: signedIn,
      parameters: [idParam("Location id (UUID)")],
      requestBody: { required: true, content: json({ $ref: "#/components/schemas/LocationServicesRequest" }) },
      responses: { "200": { description: "The saved services", content: json(dataOf({ type: "array", items: { $ref: "#/components/schemas/LocationService" } })) }, ...errors(400, 401, 403, 404) },
    },
  },
  "/api/v1/users/me/services": {
    get: {
      tags: ["My account"],
      summary: "My own services",
      description: "Dentist accounts (403 otherwise). Shown in Find a dentist at the addresses where you rent a chair, on your rental days (an address's services belong to its owner).",
      security: signedIn,
      responses: { "200": { description: "Services", content: json(dataOf({ type: "array", items: { $ref: "#/components/schemas/LocationService" } })) }, ...errors(401, 403) },
    },
    put: {
      tags: ["My account"],
      summary: "Set my own services",
      description: "Same rules as an address's services (400 `LOCATION_SERVICES_INVALID`), including who sees each price.",
      security: signedIn,
      requestBody: { required: true, content: json({ $ref: "#/components/schemas/LocationServicesRequest" }) },
      responses: { "200": { description: "The saved services", content: json(dataOf({ type: "array", items: { $ref: "#/components/schemas/LocationService" } })) }, ...errors(400, 401, 403) },
    },
  },
  "/api/v1/service-catalog": {
    get: {
      tags: ["Practices"],
      summary: "Catalogue of dental services",
      description: "Fixed codes with a suggested duration; the apps translate the names.",
      security: signedIn,
      responses: { "200": { description: "Catalogue", content: json(dataOf({ $ref: "#/components/schemas/ServiceCatalog" })) }, ...errors(401) },
    },
  },
  "/api/v1/locations/{id}/deactivate": {
    post: {
      tags: ["Practices"],
      summary: "Take an address off public view",
      description: "Owner only (a valid licence is not needed). Its chairs leave Find a chair; chairs and the review state stay. Not while it has appointments with patients or rented chairs (`409 LOCATION_IN_USE` (`details.blockers`: APPOINTMENTS, CHAIR_RENTALS, CHAIRS; `details.locationId`)).",
      security: signedIn,
      parameters: [idParam("Address id (UUID)")],
      responses: { "200": { description: "The address (`active: false`)", content: json(dataOf({ $ref: "#/components/schemas/Location" })) }, ...errors(401, 403, 404, 409) },
    },
  },
  "/api/v1/locations/{id}/reactivate": {
    post: {
      tags: ["Practices"],
      summary: "Show an address again",
      description: "Verified owner only. The address is public again once its premises are approved.",
      security: signedIn,
      parameters: [idParam("Address id (UUID)")],
      responses: { "200": { description: "The address (`active: true`)", content: json(dataOf({ $ref: "#/components/schemas/Location" })) }, ...errors(401, 403, 404) },
    },
  },
  "/api/v1/locations/reviews": {
    get: {
      tags: ["Admin – premises"],
      summary: "Premises review queue",
      description: `${staff("verification.review")} Oldest first. Leave out \`state\` to see every state.`,
      security: signedIn,
      parameters: [
        { name: "state", in: "query", schema: { type: "string", enum: [...PREMISES_REVIEW_STATES] } },
        { name: "page", in: "query", schema: { type: "integer", minimum: 1, default: 1 } },
        { name: "limit", in: "query", schema: { type: "integer", minimum: 1, maximum: MAX_PAGE_SIZE, default: DEFAULT_PAGE_SIZE } },
      ],
      responses: { "200": { description: "Addresses with clinic and owners", content: json(pageOf({ $ref: "#/components/schemas/LocationReview" })) }, ...errors(400, 401, 403) },
    },
  },
  "/api/v1/locations/{id}/review": {
    patch: {
      tags: ["Admin – premises"],
      summary: "Approve or reject an address",
      description: `${staff("verification.review")} Only a PENDING address (409 \`LOCATION_NOT_PENDING\`). A rejection needs a reason the owner will see. Staff cannot review their own clinic.`,
      security: signedIn,
      parameters: [idParam("Address id (UUID)")],
      requestBody: { required: true, content: json({ $ref: "#/components/schemas/ReviewLocationRequest" }) },
      responses: { "200": { description: "The reviewed address", content: json(dataOf({ $ref: "#/components/schemas/Location" })) }, ...errors(400, 401, 403, 404, 409) },
    },
  },
  "/api/v1/chair-listings": {
    get: {
      tags: ["Find a chair"],
      summary: "Search published chairs",
      description: "Verified dentists only. Published chairs at approved addresses of other clinics, newest first. Shows the municipality and the owner's approved username (null = anonymous); never the exact address or names.",
      security: signedIn,
      parameters: [
        { name: "q", in: "query", description: "Municipality (contains; accents and case ignored) or postal code (starts with)", schema: { type: "string", maxLength: 80 } },
        { name: "facilities", in: "query", description: "Comma-separated codes, every one must be offered, e.g. `SUCTION,PARKING`. Leave empty for all.", schema: { type: "string" } },
        { name: "unit", in: "query", description: "Only chairs that can be rented per this unit", schema: { type: "string", enum: [...CHAIR_RATE_UNITS] } },
        { name: "maxPriceMinor", in: "query", description: "At most this price in cents per `priceUnit`", schema: { type: "integer", minimum: 1 } },
        { name: "priceUnit", in: "query", description: "Unit of `maxPriceMinor` and of the price sort; default `unit`, else DAY", schema: { type: "string", enum: [...CHAIR_RATE_UNITS] } },
        { name: "sort", in: "query", schema: { type: "string", enum: ["newest", "price"], default: "newest" } },
        { name: "page", in: "query", schema: { type: "integer", minimum: 1, default: 1 } },
        { name: "limit", in: "query", schema: { type: "integer", minimum: 1, maximum: MAX_PAGE_SIZE, default: DEFAULT_PAGE_SIZE } },
      ],
      responses: { "200": { description: "Chairs", content: json(pageOf({ $ref: "#/components/schemas/PublicChair" })) }, ...errors(400, 401, 403) },
    },
  },
  "/api/v1/chair-listings/{id}": {
    get: {
      tags: ["Find a chair"],
      summary: "One published chair",
      description: "Verified dentists only. 404 unless the listing is published and its address approved.",
      security: signedIn,
      parameters: [idParam("Chair id (UUID)")],
      responses: { "200": { description: "The chair", content: json(dataOf({ $ref: "#/components/schemas/PublicChair" })) }, ...errors(401, 403, 404) },
    },
  },
  "/api/v1/chair-listings/{id}/rentals": {
    post: {
      tags: ["Chair rentals"],
      summary: "Ask to rent a chair",
      description: "Verified dentists, for a published chair of another clinic. The period is in the address\u2019s local time: `HOUR` = whole hours of one day (`date`, `startHour`, `endHour` up to 24), `DAY` = days from `startDate` to `endDate` inclusive, `CALENDAR_MONTH` = `months` whole months from `startMonth` (YYYY-MM). Hourly periods must fall inside the chair\u2019s hours (`reason` OUTSIDE_HOURS). Days and months are worked in the chair\u2019s hours on each day they are set; a day rental is charged per such day, and a period with none is refused (`reason` NO_WORKING_DAYS). The clinic\u2019s week is frozen on the rental (`workWeek`). It must start in the future (within a year) and be at least the chair\u2019s minimum for that unit (400 `RENTAL_MINIMUM`, `details.minimum`); the unit must be offered (400 `RENTAL_PERIOD`, `details.reason`). The price is frozen from the current price. 409 `CHAIR_NOT_AVAILABLE` if part of the time is already rented, `RENTAL_DUPLICATE` if you already asked for that time, `OWN_CHAIR` for your own clinic; 400 `RENTAL_CONTACT_DETAILS` for phone numbers, emails or links in the message.",
      security: signedIn,
      parameters: [idParam("Chair id (UUID)")],
      requestBody: { required: true, content: json({ $ref: "#/components/schemas/CreateRentalRequest" }) },
      responses: { "201": { description: "The request (PENDING)", content: json(dataOf({ $ref: "#/components/schemas/Rental" })) }, ...errors(400, 401, 403, 404, 409) },
    },
  },
  "/api/v1/rentals/mine": {
    get: {
      tags: ["Chair rentals"],
      summary: "My requests and rentals",
      description: "As the renter, earliest start first. A waiting request that has started is shown as EXPIRED. Before acceptance only the municipality and the owner\u2019s username are shown; after acceptance also the clinic, exact address, phone and the owner\u2019s name and email.",
      security: signedIn,
      parameters: [
        { name: "status", in: "query", description: "Comma-separated statuses, e.g. `PENDING,ACCEPTED`. Leave empty for all.", schema: { type: "string" } },
        { name: "page", in: "query", schema: { type: "integer", minimum: 1, default: 1 } },
        { name: "limit", in: "query", schema: { type: "integer", minimum: 1, maximum: MAX_PAGE_SIZE, default: DEFAULT_PAGE_SIZE } },
      ],
      responses: { "200": { description: "Rentals", content: json(pageOf({ $ref: "#/components/schemas/Rental" })) }, ...errors(400, 401) },
    },
  },
  "/api/v1/rentals/incoming": {
    get: {
      tags: ["Chair rentals"],
      summary: "Requests and rentals of my chairs",
      description: "As a clinic owner: who asked for or rented which chair, when and for how much. The renter\u2019s username, rating as a renter (`renter.rating`) and verified licence are shown; name and email after acceptance.",
      security: signedIn,
      parameters: [
        { name: "status", in: "query", description: "Comma-separated statuses, e.g. `PENDING`. Leave empty for all.", schema: { type: "string" } },
        { name: "chairId", in: "query", description: "Only this chair", schema: { type: "string", format: "uuid" } },
        { name: "page", in: "query", schema: { type: "integer", minimum: 1, default: 1 } },
        { name: "limit", in: "query", schema: { type: "integer", minimum: 1, maximum: MAX_PAGE_SIZE, default: DEFAULT_PAGE_SIZE } },
      ],
      responses: { "200": { description: "Rentals", content: json(pageOf({ $ref: "#/components/schemas/Rental" })) }, ...errors(400, 401) },
    },
  },
  "/api/v1/rentals/{id}": {
    get: {
      tags: ["Chair rentals"],
      summary: "One rental",
      description: "For its renter or an owner of the clinic; others get 404.",
      security: signedIn,
      parameters: [idParam("Rental id (UUID)")],
      responses: { "200": { description: "The rental", content: json(dataOf({ $ref: "#/components/schemas/Rental" })) }, ...errors(401, 404) },
    },
  },
  "/api/v1/rentals/{id}/accept": {
    post: {
      tags: ["Chair rentals"],
      summary: "Accept a request",
      description: "Verified clinic owner, while the request waits and has not started. 409 `CHAIR_NOT_AVAILABLE` if the time was given to someone else, `RENTAL_STATE` if it no longer waits. Other waiting requests for overlapping times are declined automatically (`meta.autoDeclined` = how many).",
      security: signedIn,
      parameters: [idParam("Rental id (UUID)")],
      responses: { "200": { description: "The rental (ACCEPTED)", content: json(dataOf({ $ref: "#/components/schemas/Rental" })) }, ...errors(401, 403, 404, 409) },
    },
  },
  "/api/v1/rentals/{id}/cancel": {
    post: {
      tags: ["Chair rentals"],
      summary: "Cancel an accepted rental",
      description: "The renter or the clinic owner, up to 48 hours before the start (`cancel.deadline`); an optional reason without contact details. The time becomes free again. The 3rd cancellation by the same person on the same side within 90 days blocks that side for 14 days: as renter, no new requests (403 `RENTAL_BLOCKED`, `details.until`); as host, every chair is hidden from Find a chair. `meta.standing` gives the count after this cancellation. 409 `RENTAL_CANCEL_TOO_LATE` (`details.deadline`), `RENTAL_STATE`.",
      security: signedIn,
      parameters: [idParam("Rental id (UUID)")],
      requestBody: { required: false, content: json({ $ref: "#/components/schemas/CancelRentalRequest" }) },
      responses: { "200": { description: "The rental (CANCELLED)", content: json(dataOf({ $ref: "#/components/schemas/Rental" })) }, ...errors(400, 401, 404, 409) },
    },
  },
  "/api/v1/rentals/standing": {
    get: {
      tags: ["Chair rentals"],
      summary: "My cancellations and blocks",
      description: "Cancellations within the last 90 days as renter and as host, the limit (3) and the end of any 14-day block in force.",
      security: signedIn,
      responses: { "200": { description: "Renter and host standing", content: json(dataOf({ $ref: "#/components/schemas/RentalStanding" })) }, ...errors(401) },
    },
  },
  "/api/v1/rentals/{id}/decline": {
    post: {
      tags: ["Chair rentals"],
      summary: "Decline a request",
      description: "Clinic owner, while the request waits; an optional reason the requester sees (no contact details).",
      security: signedIn,
      parameters: [idParam("Rental id (UUID)")],
      requestBody: { required: false, content: json({ $ref: "#/components/schemas/DeclineRentalRequest" }) },
      responses: { "200": { description: "The rental (DECLINED)", content: json(dataOf({ $ref: "#/components/schemas/Rental" })) }, ...errors(400, 401, 403, 404, 409) },
    },
  },
  "/api/v1/rentals/{id}/review": {
    post: {
      tags: ["Chair rentals"],
      summary: "Rate the other side",
      description: "After an accepted rental has ended, the renter rates the owner who accepted (as host) and the owner rates the renter, once each, within 14 days: 1–5 stars and an optional comment without contact details. A rating is shown once both sides have rated, or when the 14 days are over (`review.theirsWaiting` until then). 409 `RENTAL_REVIEW_NOT_ALLOWED` (`details.reason`: NOT_ACCEPTED, NOT_FINISHED, WINDOW_CLOSED), `RENTAL_REVIEW_EXISTS`.",
      security: signedIn,
      parameters: [idParam("Rental id (UUID)")],
      requestBody: { required: true, content: json({ $ref: "#/components/schemas/RateRentalRequest" }) },
      responses: { "200": { description: "The rental with your rating", content: json(dataOf({ $ref: "#/components/schemas/Rental" })) }, ...errors(400, 401, 404, 409) },
    },
  },
  "/api/v1/rentals/{id}/directory": {
    put: {
      tags: ["Chair rentals"],
      summary: "Show these days in Find a dentist",
      description: "The renter, for a request or an accepted rental (409 otherwise). When shown and the chair's owner allows it (`directory.allowedByOwner`), the renter appears in Find a dentist at this address on the rental days (next 8 weeks). Default: shown.",
      security: signedIn,
      parameters: [idParam("Rental id (UUID)")],
      requestBody: { required: true, content: json({ type: "object", required: ["shown"], properties: { shown: { type: "boolean" } } }) },
      responses: { "200": { description: "The rental", content: json(dataOf({ $ref: "#/components/schemas/Rental" })) }, ...errors(400, 401, 404, 409) },
    },
  },
  "/api/v1/rentals/{id}/withdraw": {
    post: {
      tags: ["Chair rentals"],
      summary: "Withdraw my request",
      description: "The requester, while it waits.",
      security: signedIn,
      parameters: [idParam("Rental id (UUID)")],
      responses: { "200": { description: "The rental (WITHDRAWN)", content: json(dataOf({ $ref: "#/components/schemas/Rental" })) }, ...errors(401, 404, 409) },
    },
  },
  "/api/v1/locations/{id}/chairs": {
    get: {
      tags: ["Chairs"],
      summary: "Chairs at my address",
      description: "Clinic owners only (verified dentist). Each chair with its listing state, current prices and what is missing before review.",
      security: signedIn,
      parameters: [idParam("Address id (UUID)")],
      responses: { "200": { description: "Chairs", content: json(dataOf({ type: "array", items: { $ref: "#/components/schemas/Chair" } })) }, ...errors(401, 403, 404) },
    },
    post: {
      tags: ["Chairs"],
      summary: "Add a chair",
      description: "Clinic owners only, at most the number of chairs the address declares (409 `CHAIR_LIMIT_REACHED`, `details.limit`). Starts as a private DRAFT; it can be prepared before the address is approved. The description needs 20+ characters (400). Amounts are integer cents (EUR). 409 `CHAIR_CODE_TAKEN` if the name is used at this address; 400 `CHAIR_CONTACT_DETAILS` for phone numbers, emails or links in the texts.",
      security: signedIn,
      parameters: [idParam("Address id (UUID)")],
      requestBody: { required: true, content: json({ $ref: "#/components/schemas/CreateChairRequest" }) },
      responses: { "201": { description: "The new chair", content: json(dataOf({ $ref: "#/components/schemas/Chair" })) }, ...errors(400, 401, 403, 404, 409) },
    },
  },
  "/api/v1/chairs/{id}": {
    patch: {
      tags: ["Chairs"],
      summary: "Edit a chair",
      description: "Name, description (20+ characters), conditions, exclusions and facilities (the list replaces the old one). A PUBLISHED listing stays public; a change shows it again in the staff check list (`meta.changedLive`). 400 `CHAIR_CONTACT_DETAILS` for contact details in the texts.",
      security: signedIn,
      parameters: [idParam("Chair id (UUID)")],
      requestBody: { required: true, content: json({ $ref: "#/components/schemas/UpdateChairRequest" }) },
      responses: { "200": { description: "The chair", content: json(dataOf({ $ref: "#/components/schemas/Chair" })) }, ...errors(400, 401, 403, 404, 409) },
    },
    delete: {
      tags: ["Chairs"],
      summary: "Delete a chair",
      description: "Removes the chair, its listing, its price history and its past rentals. 409 `CHAIR_IN_USE` while rental requests wait or a rental has not ended.",
      security: signedIn,
      parameters: [idParam("Chair id (UUID)")],
      responses: { "204": { description: "Deleted" }, ...errors(401, 403, 404, 409) },
    },
  },
  "/api/v1/chairs/{id}/rates": {
    put: {
      tags: ["Chairs"],
      summary: "Set the prices",
      description: "The ways to rent the chair, at most one price per unit: by the hour (the renter picks hours inside the chair's hours, at least the minimum number of hours), by the day or by the calendar month (worked in the chair's hours). Changes are kept as new versions and apply at once, without a new review; accepted rentals keep their own price.",
      security: signedIn,
      parameters: [idParam("Chair id (UUID)")],
      requestBody: { required: true, content: json({ $ref: "#/components/schemas/SetChairRatesRequest" }) },
      responses: { "200": { description: "The chair", content: json(dataOf({ $ref: "#/components/schemas/Chair" })) }, ...errors(400, 401, 403, 404) },
    },
  },
  "/api/v1/chairs/{id}/hours": {
    put: {
      tags: ["Chairs"],
      summary: "Set when the chair can be rented",
      description: "Clinic owner. The whole week, per weekday (1 = Monday … 7 = Sunday) up to 2 intervals, HH:MM in 5-minute steps, closing after opening, no overlap; days left out are not offered. By the hour the renter picks hours inside them; by the day or month they are worked in full. Independent of the address's patient hours. Needed before publishing (`missingToPublish` HOURS). 400 `OPENING_HOURS_INVALID` (`details.reason`, `details.weekday`).",
      security: signedIn,
      parameters: [idParam("Chair id (UUID)")],
      requestBody: { required: true, content: json({ $ref: "#/components/schemas/SetChairHoursRequest" }) },
      responses: { "200": { description: "The chair", content: json(dataOf({ $ref: "#/components/schemas/Chair" })) }, ...errors(400, 401, 403, 404) },
    },
  },
  "/api/v1/chairs/{id}/publish": {
    post: {
      tags: ["Chairs"],
      summary: "Publish",
      description: "Publishes at once from DRAFT or UNPUBLISHED; staff check it afterwards and may deactivate it. A chair deactivated by staff (REJECTED) can be published again only by staff (409 `CHAIR_DEACTIVATED`). Needs at least one price, the chair's hours and a description (409 `CHAIR_NOT_READY`, `details.missing`: PRICE, HOURS, DESCRIPTION, EXTRA_PRICE). While the address waits for its review, the request is kept (`publishWhenApproved` true, `meta.waitingForAddress` true) and the chair is published automatically when staff approve the address; the owner is notified (CHAIRS_PUBLISHED). Unpublish cancels a waiting request. Texts with phone numbers, emails, links or messenger names are refused (400 `CHAIR_CONTACT_DETAILS`, `details.fields`).",
      security: signedIn,
      parameters: [idParam("Chair id (UUID)")],
      responses: { "200": { description: "The chair", content: json(dataOf({ $ref: "#/components/schemas/Chair" })) }, ...errors(400, 401, 403, 404, 409) },
    },
  },
  "/api/v1/chairs/{id}/unpublish": {
    post: {
      tags: ["Chairs"],
      summary: "Take down",
      description: "From PUBLISHED (or an old PENDING_REVIEW) to UNPUBLISHED. The owner can publish it again.",
      security: signedIn,
      parameters: [idParam("Chair id (UUID)")],
      responses: { "200": { description: "The chair", content: json(dataOf({ $ref: "#/components/schemas/Chair" })) }, ...errors(401, 403, 404, 409) },
    },
  },
  "/api/v1/dentists": {
    get: {
      tags: ["Find a dentist"],
      summary: "Search dentists",
      description:
        "Public (no sign-in). Dentists with a verified licence and either an approved, active address of their own clinic (`kind` OWN, weekly hours) or upcoming rental days at a chair whose owner allows it (`kind` RENTED, dated `sessions` for the next 8 weeks, with the dentist's own services); each card shows the addresses that matched and `nextSession`. `q` matches the dentist's or clinic's name (accents and case do not matter); `area` a municipality or a postal code (or its first digits). `pins` has the map points of every match (not only this page, at most 500). Prices: each dentist chooses per service who sees it; `price.access` is VISIBLE (with the price), SIGN_IN (sign in to see it) or ON_REQUEST (asked at the practice). `meta.signedIn` says whether the caller was signed in. Never shows email, phone numbers, chairs or rentals.",
      security: [],
      parameters: [
        { name: "q", in: "query", schema: { type: "string", maxLength: 80 } },
        { name: "area", in: "query", schema: { type: "string", maxLength: 80 } },
        { name: "specialty", in: "query", schema: { type: "string", enum: ["GENERAL", "ORTHODONTICS", "PERIODONTICS", "SURGERY", "PEDIATRIC"] } },
        { name: "service", in: "query", schema: { type: "string", description: "Service catalogue code" } },
        { name: "language", in: "query", schema: { type: "string", description: "ISO 639-1, e.g. en" } },
        { name: "page", in: "query", schema: { type: "integer", minimum: 1, default: 1 } },
        { name: "limit", in: "query", schema: { type: "integer", minimum: 1, maximum: 30, default: 10 } },
      ],
      responses: {
        "200": {
          description: "One page of dentists and the map points of all matches",
          content: json({
            type: "object",
            properties: {
              data: { type: "object", properties: { items: { type: "array", items: { $ref: "#/components/schemas/DentistCard" } }, pins: { type: "array", items: { $ref: "#/components/schemas/MapPin" } } } },
              meta: { type: "object", properties: { page: { type: "integer" }, limit: { type: "integer" }, total: { type: "integer" }, totalPages: { type: "integer" }, signedIn: { type: "boolean" } } },
            },
          }),
        },
        ...errors(400),
      },
    },
  },
  "/api/v1/dentists/areas": {
    get: {
      tags: ["Find a dentist"],
      summary: "Areas with dentists",
      description: "Public. Municipalities with at least one listed dentist, and how many.",
      security: [],
      responses: { "200": { description: "Municipalities", content: json(dataOf({ $ref: "#/components/schemas/DentistAreas" })) } },
    },
  },
  "/api/v1/dentists/{slug}": {
    get: {
      tags: ["Find a dentist"],
      summary: "A dentist's public profile",
      description: "Public. `slug` is the link from the search (`name-<id>`) or the dentist's id. Each listed address with its map point, patient hours and services (prices as in the search). 404 for anyone not listed.",
      security: [],
      parameters: [{ name: "slug", in: "path", required: true, schema: { type: "string" } }],
      responses: {
        "200": {
          description: "The profile",
          content: json({ type: "object", properties: { data: { $ref: "#/components/schemas/PublicDentist" }, meta: { type: "object", properties: { signedIn: { type: "boolean" } } } } }),
        },
        ...errors(400, 404),
      },
    },
  },
  "/api/v1/dentists/next-times": {
    get: {
      tags: ["Find a dentist"],
      summary: "First free times of several dentists",
      description: "Public, for a results page (up to 20 `ids`, comma-separated). For each listed dentist and each of their addresses (`places`, own first, then rented chairs): the first `days` days (1–6, default 6) with free times within two weeks, for the card's service there (`service` if offered, else a check-up, else the address's first service). `days` is empty when nothing is free. Unknown dentists are left out.",
      security: [],
      parameters: [
        { name: "ids", in: "query", required: true, schema: { type: "string" } },
        { name: "service", in: "query", required: false, schema: { type: "string", description: "Service catalogue code" } },
        { name: "days", in: "query", required: false, schema: { type: "integer", minimum: 1, maximum: 6, default: 6 } },
      ],
      responses: { "200": { description: "Per dentist", content: json(dataOf({ $ref: "#/components/schemas/NextTimes" })) }, ...errors(400) },
    },
  },
  "/api/v1/dentists/{slug}/availability": {
    get: {
      tags: ["Find a dentist"],
      summary: "Free times to book",
      description: "Public. Free starts of one service (`serviceId` from the profile) at one address of a listed dentist, per local date (`days` up to 14 from `from`, today by default). An own address offers its weekly patient hours, a rented chair the rental's working times; every confirmed visit of the dentist anywhere is taken out. Starts are on 15-minute steps, at least 2 hours ahead and at most 8 weeks ahead (`firstDate`, `lastDate`). 404 `BOOKING_NOT_FOUND` (`details.reason` DENTIST, LOCATION or SERVICE).",
      security: [],
      parameters: [
        { name: "slug", in: "path", required: true, schema: { type: "string" } },
        { name: "locationId", in: "query", required: true, schema: { type: "string", format: "uuid" } },
        { name: "serviceId", in: "query", required: true, schema: { type: "string", format: "uuid" } },
        { name: "from", in: "query", required: false, schema: { type: "string", format: "date" } },
        { name: "days", in: "query", required: false, schema: { type: "integer", minimum: 1, maximum: 14, default: 7 } },
      ],
      responses: { "200": { description: "Free starts per date", content: json(dataOf({ $ref: "#/components/schemas/Availability" })) }, ...errors(400, 404) },
    },
  },
  "/api/v1/appointments": {
    post: {
      tags: ["Appointments"],
      summary: "Book an appointment",
      description: "Patient accounts. Instant booking: confirmed at once, both sides are told. The time must be one of the free starts (local date and time at the address). Service, duration and price are frozen. Up to 5 upcoming visits per patient, none overlapping. 403 `APPOINTMENT_PATIENTS_ONLY`; 404 `BOOKING_NOT_FOUND`; 409 `SLOT_NOT_AVAILABLE`, `APPOINTMENT_OVERLAP`, `APPOINTMENT_LIMIT`; 400 `APPOINTMENT_CONTACT_DETAILS`. The patient's mobile `phone` is required while none is saved (400 `PHONE_REQUIRED`, `PHONE_INVALID`) and is saved for the next bookings.",
      security: signedIn,
      requestBody: { required: true, content: json({ $ref: "#/components/schemas/BookAppointmentRequest" }) },
      responses: { "201": { description: "The appointment (CONFIRMED)", content: json(dataOf({ $ref: "#/components/schemas/Appointment" })) }, ...errors(400, 401, 403, 404, 409) },
    },
  },
  "/api/v1/appointments/phone": {
    get: {
      tags: ["Appointments"],
      summary: "My mobile phone for appointments (patient)",
      description: "`phone` is null until given (at the first booking). Only the dentist of an upcoming or recent visit sees it (until 7 days after the start, not on cancelled visits), and staff. 403 `APPOINTMENT_PATIENTS_ONLY`.",
      security: signedIn,
      responses: { "200": { description: "The phone", content: json(dataOf({ $ref: "#/components/schemas/Phone" })) }, ...errors(401, 403) },
    },
    put: {
      tags: ["Appointments"],
      summary: "Change my mobile phone (patient)",
      description: "Greek mobiles 69… (with or without +30), or + and the country code; stored as + and digits. 400 `PHONE_INVALID`.",
      security: signedIn,
      requestBody: { required: true, content: json({ $ref: "#/components/schemas/PhoneRequest" }) },
      responses: { "200": { description: "The saved phone", content: json(dataOf({ $ref: "#/components/schemas/Phone" })) }, ...errors(400, 401, 403) },
    },
  },
  "/api/v1/appointments/mine": {
    get: {
      tags: ["Appointments"],
      summary: "My appointments (patient)",
      description: "`scope=upcoming` (confirmed, not yet ended; soonest first) or `past` (everything else; latest first).",
      security: signedIn,
      parameters: [
        { name: "scope", in: "query", required: false, schema: { type: "string", enum: ["upcoming", "past"], default: "upcoming" } },
        { name: "page", in: "query", required: false, schema: { type: "integer", minimum: 1, default: 1 } },
        { name: "limit", in: "query", required: false, schema: { type: "integer", minimum: 1, maximum: MAX_PAGE_SIZE, default: DEFAULT_PAGE_SIZE } },
      ],
      responses: { "200": { description: "One page", content: json(pageOf({ $ref: "#/components/schemas/Appointment" })) }, ...errors(400, 401) },
    },
  },
  "/api/v1/appointments/dentist": {
    get: {
      tags: ["Appointments"],
      summary: "My patients' appointments (dentist)",
      description: "Every visit booked with the dentist, at own addresses and rented chairs. Same scopes as `/appointments/mine`; past confirmed visits wait to be marked completed or no-show.",
      security: signedIn,
      parameters: [
        { name: "scope", in: "query", required: false, schema: { type: "string", enum: ["upcoming", "past"], default: "upcoming" } },
        { name: "page", in: "query", required: false, schema: { type: "integer", minimum: 1, default: 1 } },
        { name: "limit", in: "query", required: false, schema: { type: "integer", minimum: 1, maximum: MAX_PAGE_SIZE, default: DEFAULT_PAGE_SIZE } },
      ],
      responses: { "200": { description: "One page", content: json(pageOf({ $ref: "#/components/schemas/Appointment" })) }, ...errors(400, 401) },
    },
  },
  "/api/v1/appointments/staff": {
    get: {
      tags: ["Admin – appointments"],
      summary: "A person's appointments (staff)",
      description:
        `${staff("users.read")} The visits of one user as patient (\`side=patient\`) or as dentist (\`side=dentist\`), upcoming or past. ` +
        "`meta.history`: upcoming, completed, no-shows, cancelled by them (and how many late), cancelled by the other side or staff.",
      security: signedIn,
      parameters: [
        { name: "userId", in: "query", required: true, schema: { type: "string", format: "uuid" } },
        { name: "side", in: "query", required: false, schema: { type: "string", enum: ["patient", "dentist"], default: "patient" } },
        { name: "scope", in: "query", required: false, schema: { type: "string", enum: ["upcoming", "past"], default: "upcoming" } },
        { name: "page", in: "query", required: false, schema: { type: "integer", minimum: 1, default: 1 } },
        { name: "limit", in: "query", required: false, schema: { type: "integer", minimum: 1, maximum: MAX_PAGE_SIZE, default: DEFAULT_PAGE_SIZE } },
      ],
      responses: { "200": { description: "One page; meta.history (AppointmentHistory)", content: json(pageOf({ $ref: "#/components/schemas/StaffAppointment" })) }, ...errors(400, 401, 403) },
    },
  },
  "/api/v1/appointments/{id}/staff-cancel": {
    post: {
      tags: ["Admin – appointments"],
      summary: "Cancel an appointment (staff)",
      description:
        `${staff("support.manage")} Until the start, with a reason (5+ characters) that both the patient and the dentist are told. ` +
        "It never counts as a late cancellation for either of them. 409 `APPOINTMENT_STATE`.",
      security: signedIn,
      parameters: [idParam("Appointment id (UUID)")],
      requestBody: { required: true, content: json({ $ref: "#/components/schemas/StaffCancelRequest" }) },
      responses: { "200": { description: "The appointment (CANCELLED)", content: json(dataOf({ $ref: "#/components/schemas/StaffAppointment" })) }, ...errors(400, 401, 403, 404, 409) },
    },
  },
  "/api/v1/appointments/time-off": {
    get: {
      tags: ["Appointments"],
      summary: "My time off (dentist)",
      description: "Time off not yet over, soonest first. `meta.places`: the addresses time off can be taken at (as listed in Find a dentist).",
      security: signedIn,
      responses: { "200": { description: "Time off", content: json(dataOf({ type: "array", items: { $ref: "#/components/schemas/TimeOff" } })) }, ...errors(401, 403) },
    },
    post: {
      tags: ["Appointments"],
      summary: "Add time off",
      description: "Dentists. Whole days (no times) or set hours, at one address (`locationId`) or all. Nothing can be booked with the dentist then; rentals are not changed. Visits already booked in it (not yet started) come back as 409 `TIME_OFF_CONFLICTS` with `details.appointments`; send again with `cancelAppointments: true` and a `reason` to cancel them (the patients are told; `meta.appointmentsCancelled`). 400 `TIME_OFF_INVALID`, `TIME_OFF_IN_PAST`, `APPOINTMENT_REASON_REQUIRED`; 403 `TIME_OFF_DENTISTS_ONLY`; 404 `BOOKING_NOT_FOUND` (an address that is not theirs).",
      security: signedIn,
      requestBody: { required: true, content: json({ $ref: "#/components/schemas/TimeOffRequest" }) },
      responses: { "201": { description: "The time off", content: json(dataOf({ $ref: "#/components/schemas/TimeOff" })) }, ...errors(400, 401, 403, 404, 409) },
    },
  },
  "/api/v1/appointments/time-off/{id}": {
    delete: {
      tags: ["Appointments"],
      summary: "Remove time off",
      description: "The dentist's own; its times can be booked again.",
      security: signedIn,
      parameters: [idParam("Time off id (UUID)")],
      responses: { "204": { description: "Removed" }, ...errors(401, 404) },
    },
  },
  "/api/v1/appointments/{id}": {
    get: {
      tags: ["Appointments"],
      summary: "One appointment",
      description: "For its patient or dentist (404 for anyone else).",
      security: signedIn,
      parameters: [idParam("Appointment id (UUID)")],
      responses: { "200": { description: "The appointment", content: json(dataOf({ $ref: "#/components/schemas/Appointment" })) }, ...errors(401, 404) },
    },
  },
  "/api/v1/appointments/{id}/cancel": {
    post: {
      tags: ["Appointments"],
      summary: "Cancel an appointment",
      description: "The patient or the dentist, until the start. Less than 30 minutes before the start (`cancel.lateFrom`) it is a late cancellation and needs a reason (400 `APPOINTMENT_REASON_REQUIRED`). The other side is told. 409 `APPOINTMENT_STATE` (`details.reason`).",
      security: signedIn,
      parameters: [idParam("Appointment id (UUID)")],
      requestBody: { required: false, content: json({ $ref: "#/components/schemas/CancelAppointmentRequest" }) },
      responses: { "200": { description: "The appointment (CANCELLED)", content: json(dataOf({ $ref: "#/components/schemas/Appointment" })) }, ...errors(400, 401, 404, 409) },
    },
  },
  "/api/v1/appointments/{id}/reschedule-times": {
    get: {
      tags: ["Appointments"],
      summary: "Free times to move my appointment to (patient)",
      description: "Same dentist, address and service length; the visit's own time is not counted as taken and not listed. Same shape as the public availability. 409 `APPOINTMENT_RESCHEDULE` (`details.reason` STATUS, LATE, LIMIT) when it cannot be moved; 404 `BOOKING_NOT_FOUND` when the dentist or address is no longer listed.",
      security: signedIn,
      parameters: [
        idParam("Appointment id (UUID)"),
        { name: "from", in: "query", required: false, schema: { type: "string", format: "date" } },
        { name: "days", in: "query", required: false, schema: { type: "integer", minimum: 1, maximum: 14, default: 7 } },
      ],
      responses: { "200": { description: "Free times", content: json(dataOf({ $ref: "#/components/schemas/Availability" })) }, ...errors(400, 401, 404, 409) },
    },
  },
  "/api/v1/appointments/{id}/reschedule": {
    post: {
      tags: ["Appointments"],
      summary: "Move my appointment to another time (patient)",
      description: "One of the free times from `reschedule-times`, until 30 minutes before the visit and at most twice per visit; the booking rules apply (2 hours' notice, 8 weeks ahead). The dentist is told (APPOINTMENT_RESCHEDULED) and the reminders are sent again for the new time. 409 `APPOINTMENT_RESCHEDULE` (`details.reason` STATUS, LATE, LIMIT, SAME_TIME), `SLOT_NOT_AVAILABLE`, `APPOINTMENT_OVERLAP`.",
      security: signedIn,
      parameters: [idParam("Appointment id (UUID)")],
      requestBody: { required: true, content: json({ $ref: "#/components/schemas/RescheduleRequest" }) },
      responses: { "200": { description: "The appointment at its new time", content: json(dataOf({ $ref: "#/components/schemas/Appointment" })) }, ...errors(400, 401, 404, 409) },
    },
  },
  "/api/v1/appointments/{id}/complete": {
    post: {
      tags: ["Appointments"],
      summary: "Mark completed",
      description: "The dentist, from the start. 409 `APPOINTMENT_STATE`.",
      security: signedIn,
      parameters: [idParam("Appointment id (UUID)")],
      responses: { "200": { description: "The appointment (COMPLETED)", content: json(dataOf({ $ref: "#/components/schemas/Appointment" })) }, ...errors(401, 404, 409) },
    },
  },
  "/api/v1/appointments/{id}/no-show": {
    post: {
      tags: ["Appointments"],
      summary: "Mark no-show",
      description: "The dentist, 30 minutes after the start at the earliest (`noShowFrom`). The patient is told. 409 `APPOINTMENT_STATE`.",
      security: signedIn,
      parameters: [idParam("Appointment id (UUID)")],
      responses: { "200": { description: "The appointment (NO_SHOW)", content: json(dataOf({ $ref: "#/components/schemas/Appointment" })) }, ...errors(401, 404, 409) },
    },
  },
  "/api/v1/appointments/{id}/review": {
    post: {
      tags: ["Reviews"],
      summary: "Review a completed visit",
      description: "The patient, once, within 30 days of the dentist marking the visit completed. Stars count at once; the comment is public once staff approve it. The dentist is told. 409 `REVIEW_NOT_ALLOWED` (`details.reason` NOT_COMPLETED, EXPIRED, ALREADY_REVIEWED); 400 `APPOINTMENT_CONTACT_DETAILS`.",
      security: signedIn,
      parameters: [idParam("Appointment id (UUID)")],
      requestBody: { required: true, content: json({ $ref: "#/components/schemas/CreateReviewRequest" }) },
      responses: { "201": { description: "The review", content: json(dataOf({ $ref: "#/components/schemas/Review" })) }, ...errors(400, 401, 404, 409) },
    },
  },
  "/api/v1/reviews/mine": {
    get: {
      tags: ["Reviews"],
      summary: "My reviews (patient)",
      description: "Every review the patient wrote, newest first, with the states of the comment and of the dentist's reply (and why a text was not approved).",
      security: signedIn,
      parameters: [
        { name: "page", in: "query", required: false, schema: { type: "integer", minimum: 1, default: 1 } },
        { name: "limit", in: "query", required: false, schema: { type: "integer", minimum: 1, maximum: MAX_PAGE_SIZE, default: DEFAULT_PAGE_SIZE } },
      ],
      responses: { "200": { description: "One page", content: json(pageOf({ $ref: "#/components/schemas/Review" })) }, ...errors(400, 401) },
    },
  },
  "/api/v1/favorites": {
    get: {
      tags: ["Favourites"],
      summary: "My saved dentists (patient)",
      description: "The saved dentists still listed in Find a dentist, newest first, as search cards. 403 `APPOINTMENT_PATIENTS_ONLY`.",
      security: signedIn,
      responses: { "200": { description: "Cards", content: json(dataOf({ type: "array", items: { $ref: "#/components/schemas/DentistCard" } })) }, ...errors(401, 403) },
    },
  },
  "/api/v1/favorites/ids": {
    get: {
      tags: ["Favourites"],
      summary: "Ids of my saved dentists (patient)",
      description: "For the hearts on cards and profiles.",
      security: signedIn,
      responses: { "200": { description: "`{ ids }`", content: json(dataOf({ $ref: "#/components/schemas/FavoriteIds" })) }, ...errors(401, 403) },
    },
  },
  "/api/v1/favorites/{id}": {
    put: {
      tags: ["Favourites"],
      summary: "Save a dentist (patient)",
      description: "A listed dentist (404 `BOOKING_NOT_FOUND` otherwise); saving twice changes nothing; up to 50 (409 `FAVORITES_LIMIT`). Returns the saved ids.",
      security: signedIn,
      parameters: [idParam("Dentist id (UUID)")],
      responses: { "200": { description: "`{ ids }`", content: json(dataOf({ $ref: "#/components/schemas/FavoriteIds" })) }, ...errors(401, 403, 404, 409) },
    },
    delete: {
      tags: ["Favourites"],
      summary: "Remove a saved dentist (patient)",
      security: signedIn,
      parameters: [idParam("Dentist id (UUID)")],
      responses: { "200": { description: "`{ ids }`", content: json(dataOf({ $ref: "#/components/schemas/FavoriteIds" })) }, ...errors(401, 403) },
    },
  },
  "/api/v1/reviews/received": {
    get: {
      tags: ["Reviews"],
      summary: "My reviews (dentist)",
      description: "Every review of the dentist with its text states (newest first). `meta.summary`: what the public sees (average, count, stars).",
      security: signedIn,
      parameters: [
        { name: "page", in: "query", required: false, schema: { type: "integer", minimum: 1, default: 1 } },
        { name: "limit", in: "query", required: false, schema: { type: "integer", minimum: 1, maximum: MAX_PAGE_SIZE, default: DEFAULT_PAGE_SIZE } },
      ],
      responses: { "200": { description: "One page", content: json(pageOf({ $ref: "#/components/schemas/Review" })) }, ...errors(400, 401) },
    },
  },
  "/api/v1/reviews/{id}/reply": {
    post: {
      tags: ["Reviews"],
      summary: "Reply to a review",
      description: "The reviewed dentist, once (again after a rejection); public once staff approve it. 409 `REVIEW_STATE`.",
      security: signedIn,
      parameters: [idParam("Review id (UUID)")],
      requestBody: { required: true, content: json({ $ref: "#/components/schemas/ReplyReviewRequest" }) },
      responses: { "200": { description: "The review", content: json(dataOf({ $ref: "#/components/schemas/Review" })) }, ...errors(400, 401, 404, 409) },
    },
  },
  "/api/v1/reviews/moderation": {
    get: {
      tags: ["Reviews"],
      summary: "Reviews to check (staff)",
      description: "verification.review. `state=TO_CHECK` (a comment or reply waiting), `HIDDEN` or `ALL`.",
      security: signedIn,
      parameters: [
        { name: "state", in: "query", required: false, schema: { type: "string", enum: ["TO_CHECK", "HIDDEN", "ALL"], default: "TO_CHECK" } },
        ...[
        { name: "page", in: "query", required: false, schema: { type: "integer", minimum: 1, default: 1 } },
        { name: "limit", in: "query", required: false, schema: { type: "integer", minimum: 1, maximum: MAX_PAGE_SIZE, default: DEFAULT_PAGE_SIZE } },
      ],
      ],
      responses: { "200": { description: "One page", content: json(pageOf({ $ref: "#/components/schemas/Review" })) }, ...errors(400, 401, 403) },
    },
  },
  "/api/v1/reviews/{id}/moderate": {
    post: {
      tags: ["Reviews"],
      summary: "Approve or reject a review text (staff)",
      description: "verification.review. `part` COMMENT or REPLY, which must be PENDING; a rejection needs a reason and its author is told. 409 `REVIEW_STATE`.",
      security: signedIn,
      parameters: [idParam("Review id (UUID)")],
      requestBody: { required: true, content: json({ $ref: "#/components/schemas/ModerateReviewRequest" }) },
      responses: { "200": { description: "The review", content: json(dataOf({ $ref: "#/components/schemas/Review" })) }, ...errors(400, 401, 403, 404, 409) },
    },
  },
  "/api/v1/reviews/{id}/hide": {
    post: {
      tags: ["Reviews"],
      summary: "Hide or show a review (staff)",
      description: "verification.review. A hidden review (stars included) is not public and not counted; hiding needs a reason.",
      security: signedIn,
      parameters: [idParam("Review id (UUID)")],
      requestBody: { required: true, content: json({ $ref: "#/components/schemas/HideReviewRequest" }) },
      responses: { "200": { description: "The review", content: json(dataOf({ $ref: "#/components/schemas/Review" })) }, ...errors(400, 401, 403, 404) },
    },
  },
  "/api/v1/dentists/{slug}/reviews": {
    get: {
      tags: ["Find a dentist"],
      summary: "A dentist's reviews",
      description: "Public. Not hidden, newest first; the reviewer as an abbreviated name; comment and reply only once approved. `meta.summary`: average, count and stars.",
      security: [],
      parameters: [{ name: "slug", in: "path", required: true, schema: { type: "string" } }, ...[
        { name: "page", in: "query", required: false, schema: { type: "integer", minimum: 1, default: 1 } },
        { name: "limit", in: "query", required: false, schema: { type: "integer", minimum: 1, maximum: MAX_PAGE_SIZE, default: DEFAULT_PAGE_SIZE } },
      ]],
      responses: { "200": { description: "One page", content: json(pageOf({ $ref: "#/components/schemas/PublicReview" })) }, ...errors(400, 404) },
    },
  },
  "/api/v1/notifications": {
    get: {
      tags: ["Notifications"],
      summary: "My notifications",
      description: `Signed in. Newest first; \`unread=true\` for unread only. \`meta.unread\` is the unread count. Each has a \`type\` (${NOTIFICATION_TYPE_NAMES.join(", ")}), \`data\` for the text and a \`link\` (website path). Staff also get the ADMIN_* types for things waiting for their check.`,
      security: signedIn,
      parameters: [
        { name: "unread", in: "query", schema: { type: "string", enum: ["true", "false"] } },
        { name: "page", in: "query", schema: { type: "integer", minimum: 1, default: 1 } },
        { name: "limit", in: "query", schema: { type: "integer", minimum: 1, maximum: MAX_PAGE_SIZE, default: DEFAULT_PAGE_SIZE } },
      ],
      responses: { "200": { description: "Notifications", content: json(pageOf({ $ref: "#/components/schemas/Notification" })) }, ...errors(400, 401) },
    },
  },
  "/api/v1/notifications/unread-count": {
    get: {
      tags: ["Notifications"],
      summary: "How many unread",
      description: "Signed in. For the bell.",
      security: signedIn,
      responses: { "200": { description: "Unread count", content: json(dataOf({ $ref: "#/components/schemas/UnreadCount" })) }, ...errors(401) },
    },
  },
  "/api/v1/notifications/{id}/read": {
    post: {
      tags: ["Notifications"],
      summary: "Mark one read",
      description: "Signed in; only your own (404 otherwise). Returns the unread count.",
      security: signedIn,
      parameters: [idParam("Notification id (UUID)")],
      responses: { "200": { description: "Unread count", content: json(dataOf({ $ref: "#/components/schemas/UnreadCount" })) }, ...errors(400, 401, 404) },
    },
  },
  "/api/v1/notifications/read-all": {
    post: {
      tags: ["Notifications"],
      summary: "Mark all read",
      description: "Signed in.",
      security: signedIn,
      responses: { "200": { description: "Unread count (0)", content: json(dataOf({ $ref: "#/components/schemas/UnreadCount" })) }, ...errors(401) },
    },
  },
  "/api/v1/commission": {
    get: {
      tags: ["Rentals"],
      summary: "The platform's commission now",
      description: "Signed in. One percentage for everyone, taken from the owner's side of each chair rental: the renter pays the total, the owner receives the total minus the commission. 0 when none was ever set.",
      security: signedIn,
      responses: { "200": { description: "The rate in effect", content: json(dataOf({ $ref: "#/components/schemas/CommissionRate" })) }, ...errors(401) },
    },
    put: {
      tags: ["Admin – finance"],
      summary: "Change the commission",
      description: `${staff("finance.manage")} 0–50%, at most two decimals, with an optional note. Applies to rental requests made from now on; every rental keeps the rate of its request. Kept in the history and the audit log.`,
      security: signedIn,
      requestBody: { required: true, content: json({ $ref: "#/components/schemas/SetCommissionRequest" }) },
      responses: { "200": { description: "The new rate", content: json(dataOf({ $ref: "#/components/schemas/CommissionRate" })) }, ...errors(400, 401, 403) },
    },
  },
  "/api/v1/commission/history": {
    get: {
      tags: ["Admin – finance"],
      summary: "Commission history",
      description: `${staff("finance.manage")} The rate now and every change, newest first.`,
      security: signedIn,
      responses: { "200": { description: "Current rate and history", content: json(dataOf({ $ref: "#/components/schemas/Commission" })) }, ...errors(401, 403) },
    },
  },
  "/api/v1/chairs/reviews": {
    get: {
      tags: ["Admin – chairs"],
      summary: "Chair listing check list",
      description: `${staff("verification.review")} Oldest first. \`toCheck=true\`: published listings nobody has checked since their last change (and listings still pending from before 19 Dec 2026). Otherwise filter by \`state\`, or leave both out to see every listing.`,
      security: signedIn,
      parameters: [
        { name: "toCheck", in: "query", schema: { type: "string", enum: ["true", "false"] } },
        { name: "state", in: "query", schema: { type: "string", enum: [...CHAIR_LISTING_STATES] } },
        { name: "page", in: "query", schema: { type: "integer", minimum: 1, default: 1 } },
        { name: "limit", in: "query", schema: { type: "integer", minimum: 1, maximum: MAX_PAGE_SIZE, default: DEFAULT_PAGE_SIZE } },
      ],
      responses: { "200": { description: "Chairs with address, clinic and owners", content: json(pageOf({ $ref: "#/components/schemas/ChairReview" })) }, ...errors(400, 401, 403) },
    },
  },
  "/api/v1/chairs/{id}/review": {
    patch: {
      tags: ["Admin – chairs"],
      summary: "Mark a chair checked, deactivate or reactivate it",
      description: `${staff("verification.review")} APPROVED marks a PUBLISHED listing checked, publishes an old PENDING_REVIEW one, or reactivates a deactivated (REJECTED) one. REJECTED deactivates a PUBLISHED or PENDING_REVIEW listing with a reason the owner sees; the owner cannot publish it again. Otherwise 409 \`CHAIR_LISTING_STATE\`. Staff cannot review their own clinic.`,
      security: signedIn,
      parameters: [idParam("Chair id (UUID)")],
      requestBody: { required: true, content: json({ $ref: "#/components/schemas/ReviewChairRequest" }) },
      responses: {
        "200": {
          description: "The decision",
          content: json(dataOf({ type: "object", properties: { id: { type: "string" }, state: { type: "string", enum: [...CHAIR_LISTING_STATES] }, reviewedAt: { type: ["string", "null"], format: "date-time" }, rejectionReason: { type: ["string", "null"] } } })),
        },
        ...errors(400, 401, 403, 404, 409),
      },
    },
  },
  "/api/v1/licences": {
    get: {
      tags: ["Admin – licences"],
      summary: "Licence review queue",
      description: `${staff("verification.review")} Oldest submissions first. Leave out \`status\` to see every status.`,
      security: signedIn,
      parameters: [
        { name: "status", in: "query", schema: { type: "string", enum: [...LICENCE_STATUSES] } },
        { name: "page", in: "query", schema: { type: "integer", minimum: 1, default: 1 } },
        { name: "limit", in: "query", schema: { type: "integer", minimum: 1, maximum: MAX_PAGE_SIZE, default: DEFAULT_PAGE_SIZE } },
      ],
      responses: {
        "200": {
          description: "One page of licences with their owners",
          content: json({
            type: "object",
            properties: {
              data: { type: "array", items: { $ref: "#/components/schemas/AdminLicence" } },
              meta: {
                type: "object",
                properties: { page: { type: "integer" }, limit: { type: "integer" }, total: { type: "integer" }, totalPages: { type: "integer" } },
              },
            },
          }),
        },
        ...errors(400, 401, 403),
      },
    },
  },
  "/api/v1/licences/{id}": {
    patch: {
      tags: ["Admin – licences"],
      summary: "Approve or reject a licence",
      description: `${staff("verification.review")} Only a PENDING licence (409 \`LICENCE_NOT_PENDING\` otherwise). Sets the owner's verificationStatus to the decision. A rejection needs a reason the professional will see.`,
      security: signedIn,
      parameters: [{ name: "id", in: "path", required: true, description: "Licence id (UUID)", schema: { type: "string", format: "uuid" } }],
      requestBody: { required: true, content: json({ $ref: "#/components/schemas/ReviewLicenceRequest" }) },
      responses: { "200": { description: "The reviewed licence", content: json(dataOf({ $ref: "#/components/schemas/Licence" })) }, ...errors(400, 401, 403, 404, 409) },
    },
  },
  "/api/v1/users/{id}/staff-roles/{role}": {
    delete: {
      tags: ["Admin – staff roles"],
      summary: "Remove a staff role",
      description: `${staff("staff.manage")} A super admin cannot remove their own SUPER_ADMIN role.`,
      security: signedIn,
      parameters: [userIdParam, roleParam],
      responses: { "200": { description: "Role removed", content: json(dataOf({ $ref: "#/components/schemas/AdminUser" })) }, ...errors(400, 401, 403, 404) },
    },
  },
};

/** Better Auth schemas its endpoints refer to. */
const AUTH_SCHEMAS = ["User", "Session"] as const;

/** Better Auth paths, prefixed with /api/auth, limited to AUTH_ENDPOINTS and tagged for Swagger. */
async function authPart(): Promise<{ paths: Record<string, JsonObject>; schemas: Record<string, JsonObject> }> {
  const generated = await auth.api.generateOpenAPISchema();
  const generatedSchemas = generated.components.schemas as Record<string, JsonObject>;
  const schemas = Object.fromEntries(
    AUTH_SCHEMAS.filter((name) => generatedSchemas[name] !== undefined).map((name) => [name, generatedSchemas[name] as JsonObject]),
  );
  const all = generated.paths as Record<string, Record<string, JsonObject>>;
  const result: Record<string, JsonObject> = {};
  for (const { path, tag, methods } of AUTH_ENDPOINTS) {
    const operations = all[path];
    if (!operations) continue;
    const tagged: Record<string, JsonObject> = {};
    for (const [method, operation] of Object.entries(operations)) {
      if (methods && !methods.includes(method)) continue;
      tagged[method] = { ...operation, tags: [tag] };
    }
    result[`/api/auth${path}`] = tagged;
  }
  // Sign-up: accountType is required and limited to the five account types.
  const signUp = (result["/api/auth/sign-up/email"]?.post as JsonObject | undefined)?.requestBody as
    | { content?: Record<string, { schema?: { properties?: JsonObject; required?: string[] } }> }
    | undefined;
  const body = signUp?.content?.["application/json"]?.schema;
  if (body?.properties) {
    body.properties.accountType = { type: "string", enum: [...ACCOUNT_TYPES], description: "One account type per user" };
    body.properties.firstName = { type: "string", maxLength: 80, example: "Maria" };
    body.properties.lastName = { type: "string", maxLength: 80, example: "Papadopoulou" };
    body.properties.name = { type: "string", description: "Send \"firstName lastName\"; the server rebuilds it from the two fields.", example: "Maria Papadopoulou" };
    body.required = [...new Set([...(body.required ?? []), "accountType", "firstName", "lastName"])];
  }
  return { paths: result, schemas };
}

export async function buildOpenApiDocument(): Promise<JsonObject> {
  const authDocs = await authPart();
  return {
    openapi: "3.1.0",
    info: {
      title: "Dental Ecosystem API",
      version: "1.0.0",
      description: [
        "**How to try the endpoints**",
        "1. Open **Auth → POST /api/auth/sign-in/email**, press *Try it out*, enter email and password, press *Execute*.",
        "2. You are now signed in on this page (session cookie). Every other endpoint works straight away.",
        "3. For Flutter or the admin panel, copy `token` from the sign-in response and use **Authorize** → bearerAuth.",
        "",
        "Responses of `/api/v1/*` are `{ data, meta? }`; errors are `{ error: { code, message } }`.",
        "Better Auth endpoints (`/api/auth/*`) return `{ code, message }` on errors.",
      ].join("\n"),
    },
    servers: [{ url: env.BETTER_AUTH_URL, description: "This API" }],
    tags: [
      { name: "Auth", description: "Sign-up, sign-in, sign-out, email confirmation" },
      { name: "Sessions", description: "Signed-in devices" },
      { name: "Password", description: "Reset and change password" },
      { name: "My account", description: "The signed-in user" },
      { name: "Admin – users", description: "Staff manage user accounts" },
      { name: "Admin – appointments", description: "Staff see and cancel patients' appointments" },
      { name: "Admin – staff roles", description: "Super admin manages staff roles" },
      { name: "Admin – licences", description: "Verification admins review professional licences" },
      { name: "Practices", description: "Clinics, their addresses and where dentists practise (verified dentists)" },
      { name: "Admin – premises", description: "Verification admins approve practice addresses" },
      { name: "Chairs", description: "Clinic owners list chairs for rent (published at once, checked by staff afterwards)" },
      { name: "Admin – chairs", description: "Verification admins check published chair listings, and deactivate or reactivate them" },
      { name: "Find a chair", description: "Verified dentists search published chairs of other clinics" },
      { name: "Chair rentals", description: "Verified dentists ask to rent a chair by the hour, day or month; clinic owners accept or decline" },
      { name: "Find a dentist", description: "Public search and profiles of verified dentists (no sign-in)" },
      { name: "Scheduled jobs", description: "Called by a scheduler every 5 minutes with CRON_SECRET; the same as `npm run jobs:run`" },
      { name: "Favourites", description: "Patients save dentists to book again quickly" },
      { name: "Reviews", description: "Patients review completed visits; dentists reply; staff approve texts and hide reviews" },
      { name: "Appointments", description: "Patients book listed dentists instantly; either side cancels; the dentist marks completed or no-show" },
      { name: "System", description: "Health" },
    ],
    paths: { ...authDocs.paths, ...V1_PATHS },
    components: {
      securitySchemes: {
        bearerAuth: { type: "http", scheme: "bearer", description: "The `token` from the sign-in response (or the `set-auth-token` header)." },
        sessionCookie: { type: "apiKey", in: "cookie", name: "better-auth.session_token", description: "Set automatically when you sign in on this page." },
        cronSecret: { type: "http", scheme: "bearer", description: "CRON_SECRET from the server's .env (scheduled-job endpoints only)." },
      },
      schemas: {
        ...authDocs.schemas,
        Error: ErrorResponse,
        Me: schema(MeResponse),
        JobResult: {
          type: "object",
          required: ["job", "ok", "count"],
          properties: {
            job: { type: "string", enum: ["reminders", "day-summaries", "review-invites", "erase-accounts", "notification-emails"] },
            ok: { type: "boolean" },
            count: { type: ["integer", "null"], description: "Items handled; null when the job is off or failed." },
            note: { type: "string" },
          },
        },
        AdminUser: schema(AdminUserResponse),
        UpdateStatusRequest: schema(UpdateStatusRequest),
        UpdateVerificationRequest: schema(UpdateVerificationRequest),
        StaffRoleRequest: schema(StaffRoleRequest),
        DentistProfile: schema(DentistProfileResponse),
        Clinic: schema(ClinicResponse),
        CreateClinic: schema(CreateClinicResponse),
        Location: schema(LocationResponse),
        MyPractice: schema(MyPracticeResponse),
        LocationReview: schema(LocationReviewResponse),
        OpeningHoursRequest: schema(OpeningHoursRequest),
        OpeningHours: schema(OpeningHoursResponse),
        LocationServicesRequest: schema(LocationServicesRequest),
        LocationService: schema(LocationServiceResponse),
        ServiceCatalog: schema(ServiceCatalogResponse),

        Chair: schema(ChairResponse),
        ChairReview: schema(ChairReviewResponse),
        CreateChairRequest: schema(CreateChairRequest, "input"),
        UpdateChairRequest: schema(UpdateChairRequest, "input"),
        SetChairHoursRequest: schema(SetChairHoursRequest, "input"),
        SetChairRatesRequest: schema(SetChairRatesRequest, "input"),
        SetCommissionRequest: schema(SetCommissionRequest, "input"),
        Notification: schema(NotificationResponse),
        SetPinRequest: schema(SetPinRequest),
        LocateAddressRequest: schema(LocateAddressRequest),
        MapPoint: schema(MapPointResponse),
        LocatedAddress: schema(LocatedAddressResponse),
        DentistCard: schema(DentistCardResponse),
        FavoriteIds: { type: "object", required: ["ids"], properties: { ids: { type: "array", items: { type: "string", format: "uuid" } } } },
        UpdateMyNameRequest: schema(UpdateMyNameRequest, "input"),
        UpdateMyLocaleRequest: schema(UpdateMyLocaleRequest, "input"),
        CloseMyAccountRequest: schema(CloseMyAccountRequest, "input"),
        MapPin: schema(MapPinResponse),
        PublicDentist: schema(PublicDentistResponse),
        DentistAreas: schema(AreasResponse),
        UnreadCount: schema(UnreadCountResponse),
        CommissionRate: schema(CommissionRateResponse),
        Commission: schema(CommissionResponse),
        ReviewChairRequest: schema(ReviewChairRequest),
        PublicChair: schema(PublicChairResponse),
        CreateRentalRequest: schema(CreateRentalRequest),
        DeclineRentalRequest: schema(DeclineRentalRequest),
        CancelRentalRequest: schema(CancelRentalRequest),
        RentalStanding: schema(RentalStandingResponse),
        RateRentalRequest: schema(RateRentalRequest),
        Rental: schema(RentalResponse),
        Availability: schema(AvailabilityResponse),
        NextTimes: schema(NextTimesResponse),
        TimeOffRequest: schema(TimeOffRequest, "input"),
        TimeOff: schema(TimeOffResponse),
        CreateReviewRequest: schema(CreateReviewRequest, "input"),
        ReplyReviewRequest: schema(ReplyReviewRequest, "input"),
        ModerateReviewRequest: schema(ModerateReviewRequest, "input"),
        HideReviewRequest: schema(HideReviewRequest, "input"),
        Review: schema(ReviewResponse),
        PublicReview: schema(PublicReviewResponse),
        RatingSummary: schema(RatingSummaryResponse),
        BookAppointmentRequest: schema(BookAppointmentRequest, "input"),
        CancelAppointmentRequest: schema(CancelAppointmentRequest, "input"),
        Appointment: schema(AppointmentResponse),
        StaffAppointment: schema(StaffAppointmentResponse),
        StaffCancelRequest: schema(StaffCancelRequest, "input"),
        AppointmentHistory: schema(AppointmentHistoryResponse),
        PhoneRequest: schema(PhoneRequest, "input"),
        Phone: schema(PhoneResponse),
        RescheduleRequest: schema(RescheduleRequest, "input"),
        Username: schema(UsernameResponse),
        MyUsername: schema(MyUsernameResponse),
        UsernameRequest: schema(UsernameRequest, "input"),
        CreateClinicRequest: schema(CreateClinicRequest, "input"),
        ClinicNamesRequest: schema(ClinicNamesRequest, "input"),
        LocationRequest: schema(LocationRequest, "input"),
        ReviewLocationRequest: schema(ReviewLocationRequest),
        MyDentistProfile: schema(MyDentistProfileResponse),
        DentistProfileRequest: schema(DentistProfileRequest, "input"),
        Licence: schema(LicenceResponse),
        MyLicence: schema(MyLicenceResponse),
        AdminLicence: schema(AdminLicenceResponse),
        LicenceDetailsRequest: schema(LicenceDetailsRequest),
        ReviewLicenceRequest: schema(ReviewLicenceRequest),
      },
    },
  };
}
