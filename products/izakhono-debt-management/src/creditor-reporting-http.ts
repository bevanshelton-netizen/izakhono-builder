import {
  runCreditorDashboard,
  type CreditorReportingRuntime,
} from "./creditor-reporting-runtime";

const HEADERS = {
  "content-type": "application/json; charset=utf-8",
  "cache-control": "no-store, private",
  "x-content-type-options": "nosniff",
  "referrer-policy": "no-referrer",
};

function json(body: unknown, status: number): Response {
  return new Response(JSON.stringify(body), { status, headers: HEADERS });
}

/**
 * Framework-neutral GET handler for the creditor dashboard.
 * Authentication and tenant resolution are delegated to the trusted server runtime.
 * Query-string tenant, actor, role and account identifiers are deliberately ignored.
 */
export function createCreditorReportingHttpHandler(
  runtime: CreditorReportingRuntime,
): (request: Request) => Promise<Response> {
  return async (request: Request): Promise<Response> => {
    if (request.method !== "GET") {
      return new Response(JSON.stringify({ ok: false, reason: "METHOD_NOT_ALLOWED" }), {
        status: 405,
        headers: { ...HEADERS, allow: "GET" },
      });
    }

    let url: URL;
    try {
      url = new URL(request.url);
    } catch {
      return json({ ok: false, reason: "INVALID_REQUEST" }, 400);
    }

    const from = url.searchParams.get("from") ?? "";
    const to = url.searchParams.get("to") ?? "";
    const result = await runCreditorDashboard({ from, to }, runtime);
    return result.ok
      ? json({ ok: true, dashboard: result.dashboard }, 200)
      : json({ ok: false, reason: result.reason }, result.status);
  };
}
