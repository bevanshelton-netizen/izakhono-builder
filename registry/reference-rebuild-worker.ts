import type { SupervisorWorkerHandler, SupervisorWorkerHandlers, WorkerResult } from "./worker-executor";
import { validateReferenceUrl } from "../apps/izakhono-forge/lib/reference-url.mjs";

/**
 * Capture is delegated to an isolated browser provider. This worker never fetches
 * user-supplied URLs itself. The provider must enforce DNS/egress and redirect
 * policy in its own network boundary and return machine-readable attestations.
 */
export type ReferenceCaptureRequest = {
  url: string;
  maxPages: 1;
  viewport: { width: 1440; height: 900 };
  javascript: true;
};
export type ReferenceCaptureReport = {
  finalUrl: string;
  title: string;
  observedAt: string;
  screenshot: { artifactId: string; sha256: string };
  networkPolicy: {
    publicAddressesOnly: boolean;
    redirectsRevalidated: boolean;
    metadataBlocked: boolean;
  };
};
export type IsolatedReferenceCaptureProvider = (
  request: ReferenceCaptureRequest,
) => Promise<ReferenceCaptureReport>;

function parseInput(input: unknown): { url: string } {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw new Error("reference_input_must_be_an_object");
  }
  const url = validateReferenceUrl((input as Record<string, unknown>).url);
  if (!url) throw new Error("reference_url_rejected");
  return { url };
}

export function createReferenceStudyWorkerHandler(
  capture: IsolatedReferenceCaptureProvider,
): SupervisorWorkerHandler {
  return async (job, context): Promise<WorkerResult> => {
    if (job.workerId !== "reference-study-worker") throw new Error("worker_ownership_mismatch");
    const { url } = parseInput(job.input);
    const report = await capture({
      url,
      maxPages: 1,
      viewport: { width: 1440, height: 900 },
      javascript: true,
    });
    if (!report || !validateReferenceUrl(report.finalUrl)) {
      throw new Error("capture_final_url_rejected");
    }
    if (!report.networkPolicy ||
        report.networkPolicy.publicAddressesOnly !== true ||
        report.networkPolicy.redirectsRevalidated !== true ||
        report.networkPolicy.metadataBlocked !== true) {
      throw new Error("capture_network_policy_not_attested");
    }
    if (!report.screenshot ||
        !/^[A-Za-z0-9][A-Za-z0-9._:-]{7,255}$/.test(report.screenshot.artifactId) ||
        !/^[a-f0-9]{64}$/i.test(report.screenshot.sha256)) {
      throw new Error("capture_screenshot_evidence_invalid");
    }
    if (typeof report.title !== "string" || report.title.length > 500 ||
        typeof report.observedAt !== "string" || !Number.isFinite(Date.parse(report.observedAt))) {
      throw new Error("capture_page_metadata_invalid");
    }
    return {
      summary: "Authorized reference page captured by the isolated provider.",
      checks: [{
        name: "secure_reference_capture",
        passed: true,
        detail: "Provider attested public-address-only routing, redirect revalidation and metadata endpoint blocking.",
      }],
      artifact: {
        kind: "reference-page-observation",
        requestedUrl: url,
        finalUrl: report.finalUrl,
        title: report.title,
        observedAt: report.observedAt,
        viewport: { width: 1440, height: 900 },
        screenshot: report.screenshot,
        providerPolicyAttestation: report.networkPolicy,
        idempotencyKey: context.idempotencyKey,
        attempt: context.attempt,
      },
    };
  };
}

/** Merge this handler into the supervisor's registered handler map once an
 * approved isolated browser provider is provisioned and configured. */
export function createReferenceStudyWorkerHandlers(
  capture: IsolatedReferenceCaptureProvider,
): SupervisorWorkerHandlers {
  return { "reference-study-worker": createReferenceStudyWorkerHandler(capture) };
}
