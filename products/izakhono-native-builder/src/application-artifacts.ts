/**
 * Safe, deterministic compiler from a validated application blueprint to
 * portable preview/scaffold artifacts. No customer text is executed.
 */
import {
  validateApplicationBlueprint,
  type ApplicationBlueprint,
} from "./application-factory.js";

export interface ApplicationArtifactBundle {
  schema: "izakhono.application-artifacts/v1";
  applicationId: string;
  tenantId: string;
  status: "preview_scaffold";
  files: Record<string, string>;
  warnings: string[];
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, char => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  })[char] as string);
}
function json(value: unknown): string {
  return JSON.stringify(value, null, 2) + "\n";
}
function safeFilePart(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9_-]+/g, "-").replace(/^-|-$/g, "").slice(0, 60) || "page";
}

function pageHtml(blueprint: ApplicationBlueprint, pageId: string, linkPrefix = "./"): string {
  const current = blueprint.pages.find(item => item.id === pageId);
  if (!current) throw new Error("Application page not found.");
  const links = blueprint.pages.map(item =>
    '<a href="' + linkPrefix + safeFilePart(item.id) + '.html">' + escapeHtml(item.title) + '</a>'
  ).join("\n");
  return [
    "<!doctype html>",
    '<html lang="en"><head><meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'; img-src data:; base-uri \'none\'; form-action \'none\'">',
    "<title>" + escapeHtml(current.title) + " · " + escapeHtml(blueprint.name) + "</title>",
    "<style>body{font:16px/1.6 system-ui,sans-serif;max-width:960px;margin:3rem auto;padding:0 1.25rem;background:#0a1422;color:#f5f7fb}nav{display:flex;gap:1rem;flex-wrap:wrap;border-bottom:1px solid #405267;padding:1rem 0}a{color:#75e0c0}main{padding:3rem 0}.eyebrow{color:#75e0c0;text-transform:uppercase;letter-spacing:.12em;font-size:.75rem}.panel{padding:1.5rem;border:1px solid #405267;border-radius:1rem;background:#122338}small{color:#a9b8c8}</style>",
    "</head><body>",
    "<header><small>IZAKHONO APPLICATION PREVIEW · " + escapeHtml(blueprint.kind.toUpperCase()) + "</small><h1>" + escapeHtml(blueprint.name) + "</h1></header>",
    "<nav aria-label=\"Application pages\">" + links + "</nav>",
    "<main><p class=\"eyebrow\">" + escapeHtml(current.access) + " page · " + escapeHtml(current.route) + "</p>",
    "<h2>" + escapeHtml(current.title) + "</h2>",
    '<section class="panel"><p>' + escapeHtml(current.purpose) + "</p><small>This is a generated preview scaffold. Data operations, authentication and integrations are not active in this preview.</small></section>",
    "</main><footer><small>Tenant-isolated blueprint · Private by default · Not a production deployment</small></footer>",
    "</body></html>",
    "",
  ].join("\n");
}

function indexPreviewHtml(blueprint: ApplicationBlueprint): string {
  const links = blueprint.pages.map(item =>
    '<a href="#' + safeFilePart(item.id) + '">' + escapeHtml(item.title) + '</a>'
  ).join("\n");
  const sections = blueprint.pages.map(item =>
    '<section id="' + safeFilePart(item.id) + '"><p class="eyebrow">' +
    escapeHtml(item.access) + ' page · ' + escapeHtml(item.route) + '</p><h2>' +
    escapeHtml(item.title) + '</h2><div class="panel"><p>' + escapeHtml(item.purpose) +
    '</p><small>Static preview only. Data operations, authentication and integrations are not active.</small></div></section>'
  ).join("\n");
  return [
    "<!doctype html>",
    '<html lang="en"><head><meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    '<meta http-equiv="Content-Security-Policy" content="default-src &#39;none&#39;; style-src &#39;unsafe-inline&#39;; img-src data:; base-uri &#39;none&#39;; form-action &#39;none&#39;">',
    "<title>" + escapeHtml(blueprint.name) + " · IZAKHONO Preview</title>",
    "<style>body{font:16px/1.6 system-ui,sans-serif;max-width:960px;margin:3rem auto;padding:0 1.25rem;background:#0a1422;color:#f5f7fb}nav{display:flex;gap:1rem;flex-wrap:wrap;border-bottom:1px solid #405267;padding:1rem 0;position:sticky;top:0;background:#0a1422}a{color:#75e0c0}section{padding:2rem 0;border-bottom:1px solid #405267}.eyebrow{color:#75e0c0;text-transform:uppercase;letter-spacing:.12em;font-size:.75rem}.panel{padding:1.5rem;border:1px solid #405267;border-radius:1rem;background:#122338}small{color:#a9b8c8}</style>",
    "</head><body>",
    "<header><small>IZAKHONO APPLICATION PREVIEW · " + escapeHtml(blueprint.kind.toUpperCase()) + "</small><h1>" + escapeHtml(blueprint.name) + "</h1></header>",
    '<nav aria-label="Application pages">' + links + '</nav>',
    sections,
    "<footer><small>Tenant-isolated blueprint · Private by default · Not a production deployment</small></footer>",
    "</body></html>",
    "",
  ].join("\n");
}

function quoteIdentifier(value: string): string {
  if (!/^[A-Za-z][A-Za-z0-9_]{0,62}$/.test(value)) {
    throw new Error("Unsafe database identifier: " + value);
  }
  return '"' + value + '"';
}
function sqlColumnName(value: string): string {
  if (value === "createdAt") return "created_at";
  if (value === "updatedAt") return "updated_at";
  return value;
}
function sqlType(value: string): string {
  switch (value) {
    case "id":
    case "string":
    case "date":
    case "text": return "TEXT";
    case "number": return "REAL";
    case "boolean": return "INTEGER";
    default: throw new Error("Unsupported database field type: " + value);
  }
}

/** Generate an unapplied SQLite/D1 migration with mandatory tenant scoping. */
export function compileDatabaseMigration(blueprint: ApplicationBlueprint): string {
  const errors = validateApplicationBlueprint(blueprint);
  if (errors.length) throw new Error("Application blueprint validation failed: " + errors.join(" "));
  const statements = [
    "-- IZAKHONO generated migration · review and approve before applying.",
    "-- Every application table is tenant-scoped; runtime queries must include tenant_id.",
    "",
  ];
  for (const entity of blueprint.entities) {
    const appPart = safeFilePart(blueprint.applicationId).replace(/-/g, "_").slice(0, 23);
    const entityPart = safeFilePart(entity.name).replace(/-/g, "_").slice(0, 23);
    const table = "app_" + appPart + "_" + entityPart;
    const columns = [
      quoteIdentifier("id") + " TEXT PRIMARY KEY NOT NULL",
      quoteIdentifier("tenant_id") + " TEXT NOT NULL",
    ];
    for (const field of entity.fields) {
      if (field.name === "id") continue;
      const name = sqlColumnName(field.name);
      let definition = quoteIdentifier(name) + " " + sqlType(field.type);
      if (field.required) definition += " NOT NULL";
      if (field.name === "createdAt" || field.name === "updatedAt") definition += " DEFAULT CURRENT_TIMESTAMP";
      if (field.type === "boolean") definition += " CHECK (" + quoteIdentifier(name) + " IN (0, 1))";
      columns.push(definition);
    }
    statements.push(
      "CREATE TABLE IF NOT EXISTS " + quoteIdentifier(table) + " (\n  " + columns.join(",\n  ") + "\n);",
    );
    statements.push(
      "CREATE INDEX IF NOT EXISTS " + quoteIdentifier("idx_" + table + "_tenant") +
      " ON " + quoteIdentifier(table) + " (" + quoteIdentifier("tenant_id") + ");",
    );
    statements.push("");
  }
  return statements.join("\n") + "\n";
}

/** Produce reviewable manifests and static preview pages from a validated blueprint. */
export function compileApplicationBlueprint(blueprint: ApplicationBlueprint): ApplicationArtifactBundle {
  const errors = validateApplicationBlueprint(blueprint);
  if (errors.length) throw new Error("Application blueprint validation failed: " + errors.join(" "));
  const files: Record<string, string> = {
    "application.json": json({
      schema: blueprint.schema,
      applicationId: blueprint.applicationId,
      tenantId: blueprint.tenantId,
      kind: blueprint.kind,
      name: blueprint.name,
      brief: blueprint.brief,
      status: blueprint.status,
    }),
    "routes.json": json(blueprint.pages),
    "data-model.json": json(blueprint.entities),
    "access-control.json": json({ roles: blueprint.roles, security: blueprint.security }),
    "workflows.json": json(blueprint.workflows),
    "platform-requirements.json": json(blueprint.platformFeatures),
    "acceptance-criteria.json": json(blueprint.acceptanceCriteria),
    "database/schema-manifest.json": json(blueprint.entities.map(entity => ({
      table: "app_" + safeFilePart(blueprint.applicationId).replace(/-/g, "_").slice(0, 23) + "_" + safeFilePart(entity.name).replace(/-/g, "_").slice(0, 23),
      tenantColumn: "tenant_id",
      tenantScoped: true,
      fields: entity.fields,
    }))),
    "database/migrations/0001_initial.sql": compileDatabaseMigration(blueprint),
    "preview/styles.css": "body{font-family:system-ui,sans-serif}\n",
  };
  for (const item of blueprint.pages) {
    files["preview/pages/" + safeFilePart(item.id) + ".html"] = pageHtml(blueprint, item.id);
  }
  files["preview/index.html"] = indexPreviewHtml(blueprint);
  return {
    schema: "izakhono.application-artifacts/v1",
    applicationId: blueprint.applicationId,
    tenantId: blueprint.tenantId,
    status: "preview_scaffold",
    files,
    warnings: [
      "Preview pages are static scaffolds; form submission and business operations are not active.",
      "Authentication, database migrations, payment and notification adapters must be provisioned and tested before production.",
      "Production deployment is not performed by this compiler.",
    ],
  };
}
