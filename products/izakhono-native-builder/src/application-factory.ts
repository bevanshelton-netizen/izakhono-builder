/**
 * IZAKHONO Native Application Factory
 *
 * Converts a natural-language application brief into a deterministic,
 * reviewable application blueprint. This is a safe specification compiler:
 * it emits structured plans, never executes customer-supplied source code.
 */
import type { ApplicationKind, PlatformServiceId } from "./platform-stack.js";

export interface ApplicationFactoryRequest {
  applicationId: string;
  tenantId: string;
  kind: ApplicationKind;
  name: string;
  brief: string;
  requestedFeatures?: PlatformServiceId[];
}

export interface ApplicationPage {
  id: string;
  title: string;
  route: string;
  purpose: string;
  access: "public" | "authenticated";
}
export interface ApplicationField {
  name: string;
  type: "id" | "string" | "number" | "boolean" | "date" | "text";
  required: boolean;
}
export interface ApplicationEntity {
  name: string;
  description: string;
  tenantScoped: true;
  fields: ApplicationField[];
}
export interface ApplicationRole {
  id: "owner" | "admin" | "member" | "viewer";
  label: string;
  permissions: string[];
}
export interface ApplicationWorkflow {
  id: string;
  name: string;
  trigger: string;
  steps: string[];
  approvalRequired: boolean;
}
export interface ApplicationBlueprint {
  schema: "izakhono.application-blueprint/v1";
  applicationId: string;
  tenantId: string;
  kind: ApplicationKind;
  name: string;
  brief: string;
  pages: ApplicationPage[];
  entities: ApplicationEntity[];
  roles: ApplicationRole[];
  workflows: ApplicationWorkflow[];
  platformFeatures: PlatformServiceId[];
  security: {
    tenantIsolation: true;
    denyByDefault: true;
    privateFiles: true;
    auditTrail: true;
    serverSideSecretsOnly: true;
    publicReleaseRequiresEvidence: true;
  };
  acceptanceCriteria: string[];
  status: "draft_blueprint";
}

const BASE_ROLES: ApplicationRole[] = [
  { id: "owner", label: "Owner", permissions: ["*"] },
  { id: "admin", label: "Administrator", permissions: ["app:read", "app:manage", "members:manage", "records:read", "records:write", "reports:read"] },
  { id: "member", label: "Member", permissions: ["app:read", "records:read", "records:write"] },
  { id: "viewer", label: "Viewer", permissions: ["app:read", "records:read"] },
];

const BASE_FIELDS: ApplicationField[] = [
  { name: "id", type: "id", required: true },
  { name: "createdAt", type: "date", required: true },
  { name: "updatedAt", type: "date", required: true },
];

function slug(value: string): string {
  return value.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 48) || "page";
}
function clean(value: string, max: number): string {
  return value.replace(/[\u0000-\u001f]/g, " ").trim().slice(0, max);
}
function page(id: string, title: string, route: string, purpose: string, access: ApplicationPage["access"] = "authenticated"): ApplicationPage {
  return { id, title, route, purpose, access };
}
function entity(name: string, description: string, fields: ApplicationField[]): ApplicationEntity {
  return { name, description, tenantScoped: true, fields: [...BASE_FIELDS, ...fields] };
}
function workflow(id: string, name: string, trigger: string, steps: string[], approvalRequired = false): ApplicationWorkflow {
  return { id, name, trigger, steps, approvalRequired };
}

/** Classify a natural-language brief into the closest supported application blueprint. */
export function inferApplicationKindFromBrief(brief: string, targetHint = ""): ApplicationKind {
  const text = brief.toLowerCase();
  if (/marketplace|multi[ -]?vendor|vendor platform/.test(text)) return "marketplace";
  if (/online store|e[ -]?commerce|shopping cart|product catalogue|sell products|checkout/.test(text)) return "commerce";
  if (/school|learner|student|course|training|education|enrolment|enrollment/.test(text)) return "education";
  if (/mobile app|android app|ios app|phone app|pwa/.test(text)) return "mobile-app";
  if (/enterprise|erp|large organisation|large organization/.test(text)) return "enterprise";
  if (targetHint === "website") return "website";
  return "business-system";
}

/** Recommend services from the application category and explicit brief intent. */
export function inferPlatformFeatures(kind: ApplicationKind, brief: string, requested: PlatformServiceId[] = []): PlatformServiceId[] {
  const text = brief.toLowerCase();
  const features = new Set<PlatformServiceId>(requested);
  if (["commerce", "marketplace"].includes(kind)) features.add("payments");
  if (/(search|find|catalog|directory|discover)/.test(text)) features.add("search");
  if (/(ai|assistant|automation|automate|agent)/.test(text)) features.add("ai-runtime");
  if (/(message|email|sms|notify|notification|reminder)/.test(text)) features.add("notifications");
  if (/(payment|checkout|billing|subscription|invoice|sell|order)/.test(text)) features.add("payments");
  return [...features].sort();
}

export function createApplicationBlueprint(request: ApplicationFactoryRequest): ApplicationBlueprint {
  const applicationId = clean(request.applicationId, 100);
  const tenantId = clean(request.tenantId, 100);
  const name = clean(request.name, 100);
  const brief = clean(request.brief, 4000);
  if (!applicationId || !tenantId || !name || !brief) {
    throw new Error("Application id, tenant id, name and brief are required.");
  }

  let pages: ApplicationPage[];
  let entities: ApplicationEntity[];
  let workflows: ApplicationWorkflow[];

  switch (request.kind) {
    case "website":
      pages = [page("home", "Home", "/", "Introduce the organisation and its main offering.", "public"), page("about", "About", "/about", "Explain the organisation and its approach.", "public"), page("contact", "Contact", "/contact", "Provide a clear enquiry path.", "public")];
      entities = [entity("Enquiry", "A visitor enquiry submitted through the contact journey.", [{ name: "name", type: "string", required: true }, { name: "email", type: "string", required: true }, { name: "message", type: "text", required: true }, { name: "status", type: "string", required: true }])];
      workflows = [workflow("enquiry-review", "Enquiry review", "A visitor submits an enquiry.", ["Validate and store the enquiry.", "Queue a notification only when an approved messaging adapter is enabled.", "Track response and resolution."])];
      break;
    case "mobile-app":
      pages = [page("home", "Home", "/", "Show the user's main tasks.", "authenticated"), page("activity", "Activity", "/activity", "Show recent user activity."), page("profile", "Profile", "/profile", "Manage the user's profile."), page("settings", "Settings", "/settings", "Manage preferences and access.")];
      entities = [entity("UserProfile", "Tenant-scoped application profile.", [{ name: "displayName", type: "string", required: true }, { name: "preferences", type: "text", required: false }]), entity("Activity", "User-visible application activity.", [{ name: "type", type: "string", required: true }, { name: "summary", type: "text", required: true }])];
      workflows = [workflow("profile-onboarding", "Profile onboarding", "A user completes registration.", ["Create a tenant-scoped profile.", "Apply the least-privilege member role.", "Show the user's next recommended action."])];
      break;
    case "business-system":
    case "enterprise":
      pages = [page("dashboard", "Dashboard", "/app", "Summarise operational activity."), page("records", "Records", "/app/records", "Manage core business records."), page("tasks", "Tasks", "/app/tasks", "Track work and ownership."), page("reports", "Reports", "/app/reports", "Review operational performance.")];
      entities = [entity("BusinessRecord", "A core record owned by one tenant.", [{ name: "name", type: "string", required: true }, { name: "description", type: "text", required: false }, { name: "status", type: "string", required: true }]), entity("Task", "A work item assigned within the tenant.", [{ name: "title", type: "string", required: true }, { name: "assigneeId", type: "string", required: false }, { name: "status", type: "string", required: true }, { name: "dueDate", type: "date", required: false }])];
      workflows = [workflow("record-lifecycle", "Record lifecycle", "An authorised member creates or updates a record.", ["Validate tenant membership and permission.", "Save the record with an audit event.", "Refresh relevant dashboard and report data."]), workflow("task-assignment", "Task assignment", "A task is assigned to a team member.", ["Verify the assignee belongs to the tenant.", "Record assignment and due date.", "Queue an assignee notification only when the tenant has enabled an approved messaging adapter."])];
      break;
    case "marketplace":
      pages = [page("marketplace", "Marketplace", "/", "Discover available listings.", "public"), page("listing", "Listing details", "/listings/:listingId", "Review a listing and its terms.", "public"), page("buyer-orders", "My Orders", "/app/orders", "Track buyer orders."), page("seller-dashboard", "Seller Dashboard", "/seller", "Manage seller listings and orders.")];
      entities = [entity("Listing", "A tenant-owned marketplace listing.", [{ name: "title", type: "string", required: true }, { name: "description", type: "text", required: true }, { name: "price", type: "number", required: true }, { name: "status", type: "string", required: true }]), entity("Order", "A buyer order with payment state.", [{ name: "listingId", type: "string", required: true }, { name: "buyerId", type: "string", required: true }, { name: "amount", type: "number", required: true }, { name: "paymentStatus", type: "string", required: true }, { name: "status", type: "string", required: true }])];
      workflows = [workflow("listing-publication", "Listing publication", "A seller submits a listing.", ["Validate seller tenant membership.", "Review listing fields and policy.", "Publish only after authorised approval."]), workflow("order-checkout", "Order checkout", "A buyer starts checkout.", ["Revalidate listing availability and price server-side.", "Create a pending order.", "Request payment through the approved gateway adapter.", "Confirm only from a verified payment event."], true)];
      break;
    case "education":
      pages = [page("dashboard", "Learning Dashboard", "/app", "Show learner progress and next steps."), page("courses", "Courses", "/app/courses", "Browse available courses."), page("course", "Course Details", "/app/courses/:courseId", "Review course content and activities."), page("enrolments", "Enrolments", "/app/enrolments", "Manage learner enrolments.")];
      entities = [entity("Course", "A course offered by the institution.", [{ name: "title", type: "string", required: true }, { name: "description", type: "text", required: true }, { name: "status", type: "string", required: true }]), entity("Enrolment", "A learner's enrolment in a course.", [{ name: "courseId", type: "string", required: true }, { name: "learnerId", type: "string", required: true }, { name: "status", type: "string", required: true }])];
      workflows = [workflow("course-enrolment", "Course enrolment", "An authorised learner requests enrolment.", ["Verify learner and course belong to the tenant.", "Check capacity and enrolment rules.", "Create pending enrolment and queue a notification only when an approved messaging adapter is enabled.", "Confirm enrolment after any required review."])];
      break;
    case "commerce":
      pages = [page("storefront", "Storefront", "/", "Present products to prospective customers.", "public"), page("product", "Product Details", "/products/:productId", "Show product information and availability.", "public"), page("cart", "Shopping Cart", "/cart", "Review items and totals."), page("orders", "Orders", "/app/orders", "Track customer orders.")];
      entities = [entity("Product", "A tenant-owned product catalogue item.", [{ name: "name", type: "string", required: true }, { name: "description", type: "text", required: true }, { name: "price", type: "number", required: true }, { name: "inventory", type: "number", required: true }, { name: "status", type: "string", required: true }]), entity("Order", "An order with independently verified payment status.", [{ name: "items", type: "text", required: true }, { name: "amount", type: "number", required: true }, { name: "paymentStatus", type: "string", required: true }, { name: "status", type: "string", required: true }])];
      workflows = [workflow("order-checkout", "Order checkout", "A customer submits a cart.", ["Recalculate prices and stock on the server.", "Create a pending order.", "Request payment through an approved gateway.", "Confirm only after verified payment notification.", "Update stock and issue a receipt."], true)];
      break;
  }

  const requestedFeatures = inferPlatformFeatures(request.kind, brief, request.requestedFeatures);
  const acceptanceCriteria = [
    "All application records are scoped to the owning tenant.",
    "Unauthorised users cannot read or change protected records.",
    "Every write operation creates an audit event.",
    "Secrets and privileged credentials are never sent to the browser.",
    "All generated routes have an explicit public or authenticated access policy.",
    "Automated tests cover the primary workflow and its failure paths.",
    "Production release remains disabled until security, backup and deployment evidence is verified.",
  ];
  if (requestedFeatures.includes("payments")) acceptanceCriteria.push("Payment completion is accepted only from a verified server-side gateway event; browser redirects are not proof of payment.");
  return {
    schema: "izakhono.application-blueprint/v1",
    applicationId, tenantId, kind: request.kind, name, brief,
    pages, entities, roles: BASE_ROLES, workflows,
    platformFeatures: requestedFeatures,
    security: { tenantIsolation: true, denyByDefault: true, privateFiles: true, auditTrail: true, serverSideSecretsOnly: true, publicReleaseRequiresEvidence: true },
    acceptanceCriteria, status: "draft_blueprint",
  };
}

/** Reject unsafe or incomplete blueprints before provisioning or rendering. */
export function validateApplicationBlueprint(blueprint: ApplicationBlueprint): string[] {
  const errors: string[] = [];
  if (blueprint.schema !== "izakhono.application-blueprint/v1") errors.push("Unsupported blueprint schema.");
  if (!blueprint.applicationId || !blueprint.tenantId) errors.push("Application and tenant scope are required.");
  if (!blueprint.pages.length) errors.push("At least one page is required.");
  const routes = new Set<string>();
  for (const item of blueprint.pages) {
    if (!item.id || !item.route.startsWith("/")) errors.push("Every page needs an id and absolute route.");
    if (routes.has(item.route)) errors.push(`Duplicate route: ${item.route}`);
    routes.add(item.route);
  }
  const identifierPattern = /^[A-Za-z][A-Za-z0-9_]{0,62}$/;
  for (const item of blueprint.entities) {
    if (!identifierPattern.test(item.name)) errors.push(`Entity name is not a safe SQL identifier: ${item.name}`);
    if (item.tenantScoped !== true) errors.push(`Entity ${item.name} is not tenant-scoped.`);
    if (!item.fields.some(field => field.name === "id" && field.type === "id")) errors.push(`Entity ${item.name} is missing its id field.`);
    const fieldNames = new Set<string>();
    const sqlColumnNames = new Set<string>(["id", "tenant_id"]);
    for (const field of item.fields) {
      if (!identifierPattern.test(field.name)) errors.push(`Field name is not a safe SQL identifier: ${item.name}.${field.name}`);
      if (field.name === "tenant_id") errors.push(`Entity ${item.name} cannot override the reserved tenant_id field.`);
      if (fieldNames.has(field.name)) errors.push(`Duplicate field: ${item.name}.${field.name}`);
      fieldNames.add(field.name);
      const sqlName = field.name === "createdAt" ? "created_at" : field.name === "updatedAt" ? "updated_at" : field.name;
      if (sqlColumnNames.has(sqlName) && field.name !== "id") errors.push(`Duplicate database column: ${item.name}.${sqlName}`);
      sqlColumnNames.add(sqlName);
    }
  }
  if (!blueprint.security.tenantIsolation || !blueprint.security.denyByDefault || !blueprint.security.serverSideSecretsOnly) errors.push("Required security defaults are disabled.");
  if (!blueprint.acceptanceCriteria.length) errors.push("Acceptance criteria are required.");
  return errors;
}

export function applicationBlueprintFileName(name: string): string {
  return `application-${slug(name)}.blueprint.json`;
}
