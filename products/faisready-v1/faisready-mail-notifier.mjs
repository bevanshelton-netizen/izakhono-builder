import { renderLearnerAccessEmail } from "./learner-access-email.mjs";

function validEmail(value) {
  return typeof value === "string" && value.length <= 254 &&
    /^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$/.test(value);
}

function deliveryError(message, definitive = false) {
  const error = new Error(message);
  error.name = "FaisReadyMailDeliveryError";
  if (definitive) error.definitive = true;
  return error;
}

/**
 * Sends FAISReady transactional mail through the IZAKHONO Mail API.
 * A 202 response means queued, not sent. This adapter waits for the durable
 * worker's SMTP-acceptance event before returning success to fulfilment.
 */
export class FaisReadyMailNotifier {
  constructor({
    apiUrl,
    token,
    from,
    activationUrl,
    fetchImpl = globalThis.fetch,
    sleep = ms => new Promise(resolve => setTimeout(resolve, ms)),
    pollIntervalMs = 1000,
    timeoutMs = 30000,
    clock = () => Date.now(),
  } = {}) {
    if (!apiUrl || !token || !from || !activationUrl) {
      throw new Error("FAISREADY_MAIL_API_URL, FAISREADY_MAIL_API_TOKEN, FAISREADY_MAIL_FROM and FAISREADY_ACTIVATION_URL are required");
    }
    const api = new URL(apiUrl);
    const activation = new URL(activationUrl);
    if (api.protocol !== "https:" || activation.protocol !== "https:") {
      throw new Error("FAISReady production mail and activation URLs must use HTTPS");
    }
    if (!validEmail(from) || typeof fetchImpl !== "function") {
      throw new Error("A valid FAISReady sender and fetch implementation are required");
    }
    if (!Number.isInteger(pollIntervalMs) || pollIntervalMs < 100 ||
        !Number.isInteger(timeoutMs) || timeoutMs < pollIntervalMs) {
      throw new Error("Invalid mail delivery polling limits");
    }
    this.apiUrl = api.toString().replace(/\\/$/, "");
    this.token = token;
    this.from = from;
    this.activationUrl = activation.toString();
    this.fetchImpl = fetchImpl;
    this.sleep = sleep;
    this.pollIntervalMs = pollIntervalMs;
    this.timeoutMs = timeoutMs;
    this.clock = clock;
  }

  async sendCourseAccess({ to, courseName, activationCode, expiresAt, idempotencyKey }) {
    if (!validEmail(to)) throw deliveryError("Invalid learner email address", true);
    if (typeof idempotencyKey !== "string" || !idempotencyKey.trim()) {
      throw deliveryError("Mail idempotency key is required", true);
    }
    const rendered = renderLearnerAccessEmail({
      courseName, activationCode, expiresAt, activationUrl: this.activationUrl,
    });
    let response;
    try {
      response = await this.fetchImpl(`${this.apiUrl}/api/mail/send`, {
        method: "POST",
        headers: {
          authorization: `Bearer ${this.token}`,
          "content-type": "application/json",
          "idempotency-key": idempotencyKey,
        },
        body: JSON.stringify({
          kind: "transactional",
          from: this.from,
          to: [to.toLowerCase()],
          subject: rendered.subject,
          text: rendered.text,
          html: rendered.html,
        }),
      });
    } catch {
      throw deliveryError("Mail API submission outcome is unknown");
    }

    if (response.status !== 202) {
      const definitive = [400, 401, 403, 409, 422].includes(response.status);
      throw deliveryError(`Mail API rejected submission (HTTP ${response.status})`, definitive);
    }
    let accepted;
    try { accepted = await response.json(); } catch {
      throw deliveryError("Mail API accepted request but returned an unreadable receipt");
    }
    const messageId = String(accepted?.message_id || "").trim();
    if (!messageId) throw deliveryError("Mail API accepted request without a message identifier");

    const deadline = this.clock() + this.timeoutMs;
    while (this.clock() < deadline) {
      let statusResponse;
      try {
        statusResponse = await this.fetchImpl(
          `${this.apiUrl}/api/mail/messages/${encodeURIComponent(messageId)}/status`,
          { method: "GET", headers: { authorization: `Bearer ${this.token}` } },
        );
      } catch {
        throw deliveryError("Mail delivery status could not be confirmed");
      }
      if (!statusResponse.ok) throw deliveryError(`Mail delivery status unavailable (HTTP ${statusResponse.status})`);
      let status;
      try { status = await statusResponse.json(); } catch {
        throw deliveryError("Mail delivery status response was invalid");
      }
      if (status?.message_id !== messageId) throw deliveryError("Mail delivery status identity mismatch");
      if (status.status === "accepted") return { accepted: true, messageId };
      if (status.status === "failed" || status.status === "bounced") {
        throw deliveryError(`Mail delivery permanently rejected (${status.status})`, true);
      }
      await this.sleep(Math.min(this.pollIntervalMs, Math.max(0, deadline - this.clock())));
    }
    throw deliveryError("Mail remains queued; SMTP acceptance is not yet confirmed");
  }
}
