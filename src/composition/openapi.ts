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
  DecidePracticeRequest,
  LocationRequest,
  LocationResponse,
  LocationReviewResponse,
  MyPracticeResponse,
  PracticeLinkResponse,
  PracticeRequestResponse,
  PublicLocationResponse,
  ReviewLocationRequest,
} from "@/modules/practices";
import {
  ChairResponse,
  PublicChairResponse,
  ChairReviewResponse,
  CreateChairRequest,
  ReviewChairRequest,
  SetChairRatesRequest,
  UpdateChairRequest,
} from "@/modules/rent-a-chair";
import { MyUsernameResponse, ReviewUsernameRequest, UsernameRequest, UsernameResponse, UsernameReviewResponse } from "@/modules/identity";
import { MeResponse } from "@/modules/identity";
import { MAX_PAGE_SIZE, DEFAULT_PAGE_SIZE } from "@/platform/validation/pagination";
import { CHAIR_LISTING_STATES, CHAIR_RATE_UNITS } from "@/modules/rent-a-chair";
import { USERNAME_PROBLEMS, USERNAME_STATES } from "@/modules/identity";
import { LICENCE_STATUSES } from "@/modules/verification";
import { PRACTICE_APPROVAL_STATES, PREMISES_REVIEW_STATES } from "@/modules/practices";
import { ACCOUNT_TYPES, PLATFORM_ROLES } from "@/modules/identity";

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
  "/api/v1/users": {
    get: {
      tags: ["Admin – users"],
      summary: "List users",
      description: staff("users.read"),
      security: signedIn,
      parameters: [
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
        "Suspending or closing ends all the user's sessions. Staff cannot change their own status.",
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
  "/api/v1/users/me/username": {
    get: {
      tags: ["My account"],
      summary: "My public username",
      description: "The username shown instead of the private name in Marketplace and Rent a Chair. `username` is null before the first request. Not for staff accounts.",
      security: signedIn,
      responses: { "200": { description: "My username", content: json(dataOf({ $ref: "#/components/schemas/MyUsername" })) }, ...errors(401, 403) },
    },
    put: {
      tags: ["My account"],
      summary: "Choose or change my username",
      description: `3–30 Latin letters, digits and single . _ - ; starts with a letter; not the account's real first or last name (also in Greek), no staff-like words, phone numbers or links (400 \`USERNAME_INVALID\`, \`details.reason\`: ${USERNAME_PROBLEMS.join(", ")}). 409 \`USERNAME_TAKEN\`. A new name waits for staff approval; the approved one stays visible meanwhile.`,
      security: signedIn,
      requestBody: { required: true, content: json({ $ref: "#/components/schemas/UsernameRequest" }) },
      responses: { "200": { description: "My username", content: json(dataOf({ $ref: "#/components/schemas/Username" })) }, ...errors(400, 401, 403, 409) },
    },
  },
  "/api/v1/usernames/reviews": {
    get: {
      tags: ["Admin – usernames"],
      summary: "Username review queue",
      description: `${staff("verification.review")} Oldest first. Leave out \`state\` to see every state.`,
      security: signedIn,
      parameters: [
        { name: "state", in: "query", schema: { type: "string", enum: [...USERNAME_STATES] } },
        { name: "page", in: "query", schema: { type: "integer", minimum: 1, default: 1 } },
        { name: "limit", in: "query", schema: { type: "integer", minimum: 1, maximum: MAX_PAGE_SIZE, default: DEFAULT_PAGE_SIZE } },
      ],
      responses: { "200": { description: "Usernames with their accounts", content: json(pageOf({ $ref: "#/components/schemas/UsernameReview" })) }, ...errors(400, 401, 403) },
    },
  },
  "/api/v1/usernames/{id}/review": {
    patch: {
      tags: ["Admin – usernames"],
      summary: "Approve or reject a username",
      description: `${staff("verification.review")} Only a PENDING username (409 \`USERNAME_NOT_PENDING\`). Approval makes it public; a rejection needs a reason and keeps the previously approved name.`,
      security: signedIn,
      parameters: [idParam("User id (UUID)")],
      requestBody: { required: true, content: json({ $ref: "#/components/schemas/ReviewUsernameRequest" }) },
      responses: { "200": { description: "The username", content: json(dataOf({ $ref: "#/components/schemas/Username" })) }, ...errors(400, 401, 403, 404, 409) },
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
      description: "Sends the whole profile each time; the first save creates it. `phone` empty or null removes it; `languages` are ISO 639-1 codes from the list.",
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
      description: "Owner only. Changing the names does not send the addresses back to review.",
      security: signedIn,
      parameters: [idParam("Clinic id (UUID)")],
      requestBody: { required: true, content: json({ $ref: "#/components/schemas/ClinicNamesRequest" }) },
      responses: { "200": { description: "The clinic", content: json(dataOf({ $ref: "#/components/schemas/Clinic" })) }, ...errors(400, 401, 403, 404) },
    },
    delete: {
      tags: ["Practices"],
      summary: "Delete my clinic",
      description: "Owner only. Deletes the clinic with all its addresses, for good. Only when no address has appointments, rented chairs, chairs or associates: delete the chairs and end the associates first (`409 LOCATION_IN_USE` (`details.blockers`: APPOINTMENTS, CHAIR_RENTALS, CHAIRS, ASSOCIATES; `details.locationId`)). To only hide it, deactivate it instead.",
      security: signedIn,
      parameters: [idParam("Clinic id (UUID)")],
      responses: { "204": { description: "Deleted" }, ...errors(401, 403, 404, 409) },
    },
  },
  "/api/v1/clinics/{id}/deactivate": {
    post: {
      tags: ["Practices"],
      summary: "Take my clinic off public view",
      description: "Owner only (a valid licence is not needed). Deactivates every address of the clinic: they leave the practice search, their chairs leave Find a chair and no new practice requests arrive. Nothing changes if any address has appointments with patients or rented chairs (`409 LOCATION_IN_USE` (`details.blockers`: APPOINTMENTS, CHAIR_RENTALS, CHAIRS, ASSOCIATES; `details.locationId`)). Everything stays and can be turned on again.",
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
  "/api/v1/locations": {
    get: {
      tags: ["Practices"],
      summary: "Find a practice to work at",
      description: "Verified dentists. Approved addresses only, matched on clinic name, municipality or postal code.",
      security: signedIn,
      parameters: [
        { name: "q", in: "query", schema: { type: "string", maxLength: 80 } },
        { name: "page", in: "query", schema: { type: "integer", minimum: 1, default: 1 } },
        { name: "limit", in: "query", schema: { type: "integer", minimum: 1, maximum: MAX_PAGE_SIZE, default: DEFAULT_PAGE_SIZE } },
      ],
      responses: { "200": { description: "Approved practices", content: json(pageOf({ $ref: "#/components/schemas/PublicLocation" })) }, ...errors(400, 401, 403) },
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
      description: "Owner only. Deletes the address for good. Only when it has no appointments, rented chairs, chairs or associates (`409 LOCATION_IN_USE` (`details.blockers`: APPOINTMENTS, CHAIR_RENTALS, CHAIRS, ASSOCIATES; `details.locationId`)). The clinic's only address cannot be deleted: delete the clinic instead (`409 LAST_LOCATION`).",
      security: signedIn,
      parameters: [idParam("Address id (UUID)")],
      responses: { "204": { description: "Deleted" }, ...errors(401, 403, 404, 409) },
    },
  },
  "/api/v1/locations/{id}/deactivate": {
    post: {
      tags: ["Practices"],
      summary: "Take an address off public view",
      description: "Owner only (a valid licence is not needed). The address leaves the practice search, its chairs leave Find a chair and it receives no new practice requests; associates, chairs and the review state stay. Not while it has appointments with patients or rented chairs (`409 LOCATION_IN_USE` (`details.blockers`: APPOINTMENTS, CHAIR_RENTALS, CHAIRS, ASSOCIATES; `details.locationId`)).",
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
  "/api/v1/locations/{id}/practice-requests": {
    post: {
      tags: ["Practices"],
      summary: "Ask to work at a practice",
      description: "Verified dentists. Only an approved address of a clinic the dentist does not own (409 `LOCATION_NOT_AVAILABLE`). The clinic owner approves or declines. 409 `CONFLICT` if a request is already open or approved.",
      security: signedIn,
      parameters: [idParam("Address id (UUID)")],
      responses: { "201": { description: "The request", content: json(dataOf({ $ref: "#/components/schemas/PracticeLink" })) }, ...errors(401, 403, 404, 409) },
    },
  },
  "/api/v1/practice-requests": {
    get: {
      tags: ["Practices"],
      summary: "Requests and associates at my clinics",
      description: "Clinic owners. Without `state`, every state except withdrawn.",
      security: signedIn,
      parameters: [{ name: "state", in: "query", schema: { type: "string", enum: [...PRACTICE_APPROVAL_STATES] } }],
      responses: { "200": { description: "Requests", content: json(dataOf({ type: "array", items: { $ref: "#/components/schemas/PracticeRequest" } })) }, ...errors(400, 401, 403) },
    },
  },
  "/api/v1/practice-requests/{id}": {
    patch: {
      tags: ["Practices"],
      summary: "Approve or decline a request",
      description: "Owner of the practice only; the request must be PENDING (409 `PRACTICE_REQUEST_CLOSED`).",
      security: signedIn,
      parameters: [idParam("Request id (UUID)")],
      requestBody: { required: true, content: json({ $ref: "#/components/schemas/DecidePracticeRequest" }) },
      responses: { "200": { description: "The request", content: json(dataOf({ $ref: "#/components/schemas/PracticeLink" })) }, ...errors(400, 401, 403, 404, 409) },
    },
    delete: {
      tags: ["Practices"],
      summary: "Withdraw, leave or revoke",
      description: "The dentist withdraws their request or leaves the practice (WITHDRAWN); the owner revokes an approved associate (REVOKED). The owner's own link cannot be removed (409).",
      security: signedIn,
      parameters: [idParam("Request id (UUID)")],
      responses: { "200": { description: "The ended request", content: json(dataOf({ $ref: "#/components/schemas/PracticeLink" })) }, ...errors(401, 403, 404, 409) },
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
      description: "Removes the chair, its listing and its price history.",
      security: signedIn,
      parameters: [idParam("Chair id (UUID)")],
      responses: { "204": { description: "Deleted" }, ...errors(401, 403, 404) },
    },
  },
  "/api/v1/chairs/{id}/rates": {
    put: {
      tags: ["Chairs"],
      summary: "Set the prices",
      description: "The full set of current prices, at most one per unit. Changes are kept as new versions and apply at once, without a new review.",
      security: signedIn,
      parameters: [idParam("Chair id (UUID)")],
      requestBody: { required: true, content: json({ $ref: "#/components/schemas/SetChairRatesRequest" }) },
      responses: { "200": { description: "The chair", content: json(dataOf({ $ref: "#/components/schemas/Chair" })) }, ...errors(400, 401, 403, 404) },
    },
  },
  "/api/v1/chairs/{id}/publish": {
    post: {
      tags: ["Chairs"],
      summary: "Publish",
      description: "Publishes at once from DRAFT or UNPUBLISHED; staff check it afterwards and may deactivate it. A chair deactivated by staff (REJECTED) can be published again only by staff (409 `CHAIR_DEACTIVATED`). Needs an APPROVED address, at least one price and a description (409 `CHAIR_NOT_READY`, `details.missing`). Texts with phone numbers, emails, links or messenger names are refused (400 `CHAIR_CONTACT_DETAILS`, `details.fields`).",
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
      { name: "Admin – staff roles", description: "Super admin manages staff roles" },
      { name: "Admin – licences", description: "Verification admins review professional licences" },
      { name: "Practices", description: "Clinics, their addresses and where dentists practise (verified dentists)" },
      { name: "Admin – premises", description: "Verification admins approve practice addresses" },
      { name: "Chairs", description: "Clinic owners list chairs for rent (published at once, checked by staff afterwards)" },
      { name: "Admin – chairs", description: "Verification admins check published chair listings, and deactivate or reactivate them" },
      { name: "Find a chair", description: "Verified dentists search published chairs of other clinics" },
      { name: "Admin – usernames", description: "Verification admins approve public usernames" },
      { name: "System", description: "Health" },
    ],
    paths: { ...authDocs.paths, ...V1_PATHS },
    components: {
      securitySchemes: {
        bearerAuth: { type: "http", scheme: "bearer", description: "The `token` from the sign-in response (or the `set-auth-token` header)." },
        sessionCookie: { type: "apiKey", in: "cookie", name: "better-auth.session_token", description: "Set automatically when you sign in on this page." },
      },
      schemas: {
        ...authDocs.schemas,
        Error: ErrorResponse,
        Me: schema(MeResponse),
        AdminUser: schema(AdminUserResponse),
        UpdateStatusRequest: schema(UpdateStatusRequest),
        UpdateVerificationRequest: schema(UpdateVerificationRequest),
        StaffRoleRequest: schema(StaffRoleRequest),
        DentistProfile: schema(DentistProfileResponse),
        Clinic: schema(ClinicResponse),
        CreateClinic: schema(CreateClinicResponse),
        Location: schema(LocationResponse),
        PublicLocation: schema(PublicLocationResponse),
        MyPractice: schema(MyPracticeResponse),
        PracticeLink: schema(PracticeLinkResponse),
        PracticeRequest: schema(PracticeRequestResponse),
        LocationReview: schema(LocationReviewResponse),
        Chair: schema(ChairResponse),
        ChairReview: schema(ChairReviewResponse),
        CreateChairRequest: schema(CreateChairRequest, "input"),
        UpdateChairRequest: schema(UpdateChairRequest, "input"),
        SetChairRatesRequest: schema(SetChairRatesRequest, "input"),
        ReviewChairRequest: schema(ReviewChairRequest),
        PublicChair: schema(PublicChairResponse),
        Username: schema(UsernameResponse),
        MyUsername: schema(MyUsernameResponse),
        UsernameReview: schema(UsernameReviewResponse),
        UsernameRequest: schema(UsernameRequest, "input"),
        ReviewUsernameRequest: schema(ReviewUsernameRequest),
        CreateClinicRequest: schema(CreateClinicRequest, "input"),
        ClinicNamesRequest: schema(ClinicNamesRequest, "input"),
        LocationRequest: schema(LocationRequest, "input"),
        DecidePracticeRequest: schema(DecidePracticeRequest),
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
