function safeJson(response) {
  return response.json().catch(() => ({}));
}

/** Server-side client for the dedicated FAISReady learner project in IZAKHONO Core. */
export class FaisReadyCoreLearnerAuth {
  constructor({ coreUrl, projectKey, projectId = "faisready-learners", fetchImpl = globalThis.fetch } = {}) {
    if (!coreUrl || !projectKey || typeof fetchImpl !== "function") {
      throw new Error("IZAKHONO Core URL, learner project key and fetch implementation are required");
    }
    this.coreUrl = String(coreUrl).replace(/\/$/, "");
    this.projectKey = projectKey;
    this.projectId = projectId;
    this.fetchImpl = fetchImpl;
  }

  async signup({ email, password }) {
    return this.request("signup", {
      method: "POST",
      body: { email, password, user_metadata: { role: "learner", platform: "faisready" } },
    });
  }

  async signin({ email, password }) {
    return this.request("signin", { method: "POST", body: { email, password } });
  }

  async refresh(refreshToken) {
    return this.request("refresh", { method: "POST", body: { refresh_token: refreshToken } });
  }

  async resolveSession(accessToken) {
    if (typeof accessToken !== "string" || !accessToken.trim()) return null;
    let response;
    try {
      response = await this.fetchImpl(
        `${this.coreUrl}/v1/auth/${encodeURIComponent(this.projectId)}/me`,
        { method: "GET", headers: { authorization: `Bearer ${accessToken}`, "x-project-key": this.projectKey } },
      );
    } catch {
      throw new Error("IZAKHONO Core learner authentication is unavailable");
    }
    if (response.status === 401 || response.status === 403) return null;
    if (!response.ok) throw new Error("IZAKHONO Core learner authentication failed");
    const user = await safeJson(response);
    if (!user?.id || !user?.email) return null;
    return user;
  }

  async signout({ accessToken, refreshToken } = {}) {
    if (!accessToken) return false;
    const result = await this.request("signout", {
      method: "POST",
      accessToken,
      body: refreshToken ? { refresh_token: refreshToken } : {},
    });
    return result?.ok === true;
  }

  async request(action, { method, body, accessToken } = {}) {
    let response;
    try {
      response = await this.fetchImpl(
        `${this.coreUrl}/v1/auth/${encodeURIComponent(this.projectId)}/${action}`,
        {
          method,
          headers: {
            "content-type": "application/json",
            "x-project-key": this.projectKey,
            ...(accessToken ? { authorization: `Bearer ${accessToken}` } : {}),
          },
          body: JSON.stringify(body || {}),
        },
      );
    } catch {
      throw new Error("IZAKHONO Core learner authentication is unavailable");
    }
    const data = await safeJson(response);
    if (!response.ok) {
      const error = new Error(data?.error || "Learner authentication failed");
      error.status = response.status;
      throw error;
    }
    return data;
  }
}
