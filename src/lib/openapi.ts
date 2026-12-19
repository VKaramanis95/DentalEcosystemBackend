import { z } from "zod";
import { auth } from "@/config/auth";
import { env } from "@/config/env";
import {
  AdminUserResponse,
  StaffRoleRequest,
  UpdateStatusRequest,
  UpdateVerificationRequest,
} from "@/dtos/admin-users.dto";
import {
  AdminLicenceResponse,
  LicenceDetailsRequest,
  LicenceResponse,
  MyLicenceResponse,
  ReviewLicenceRequest,
} from "@/dtos/licences.dto";
import { DentistProfileRequest, DentistProfileResponse, MyDentistProfileResponse } from "@/dtos/dentist-profiles.dto";
import { MeResponse } from "@/dtos/users.dto";
import { MAX_PAGE_SIZE, DEFAULT_PAGE_SIZE } from "@/lib/pagination";
import { LICENCE_STATUSES } from "@/models/licence.model";
import { ACCOUNT_TYPES, PLATFORM_ROLES } from "@/models/user.model";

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
