import { readFile, realpath, stat } from "node:fs/promises";
import path from "node:path";

function httpError(status, message) {
  const error = new Error(message);
  error.status = status;
  return error;
}

function safeFilename(value) {
  const name = String(value || "course-material").replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 120);
  return name || "course-material";
}

/** Reads only manifest-listed files from a private directory outside the public web root. */
export class FileSystemFaisReadyCourseStore {
  constructor({ root, manifest = {} } = {}) {
    if (!root || !path.isAbsolute(root)) throw new Error("Private FAISReady course content root must be an absolute path");
    this.root = path.resolve(root);
    this.manifest = manifest;
  }

  async getCourseAsset(courseId) {
    const item = this.manifest[courseId];
    if (!item || typeof item.path !== "string" || !item.path.trim()) {
      throw httpError(503, "Course material is not provisioned");
    }
    const candidate = path.resolve(this.root, item.path);
    if (!candidate.startsWith(this.root + path.sep)) throw httpError(400, "Invalid course material path");
    let body;
    try {
      const [rootReal, fileReal] = await Promise.all([realpath(this.root), realpath(candidate)]);
      if (!fileReal.startsWith(rootReal + path.sep)) throw httpError(400, "Course material resolves outside the private root");
      const metadata = await stat(fileReal);
      if (!metadata.isFile() || metadata.size > 50 * 1024 * 1024) {
        throw httpError(413, "Course material exceeds the private download limit");
      }
      body = await readFile(fileReal);
    } catch (error) {
      if (error?.code === "ENOENT") throw httpError(503, "Course material is not available");
      throw error;
    }
    const contentType = ["application/pdf", "application/zip"].includes(item.contentType)
      ? item.contentType : "application/octet-stream";
    return {
      body,
      contentType,
      filename: safeFilename(item.filename || path.basename(item.path)),
    };
  }
}

/**
 * Learner activation and course access boundary.
 * Core Auth proves the learner identity; the PostgreSQL entitlement proves
 * that this identity has paid for and activated the requested course.
 */
export class FaisReadyLearnerPortal {
  constructor({ auth, fulfillment, store, courseStore } = {}) {
    if (!auth || typeof auth.resolveSession !== "function") throw new Error("IZAKHONO Core learner auth is required");
    if (!fulfillment || typeof fulfillment.activate !== "function") throw new Error("FAISReady fulfilment service is required");
    if (!store || typeof store.hasActiveEntitlement !== "function" || typeof store.listActiveCourses !== "function") {
      throw new Error("Durable learner entitlement store is required");
    }
    if (!courseStore || typeof courseStore.getCourseAsset !== "function") throw new Error("Private course content store is required");
    this.auth = auth;
    this.fulfillment = fulfillment;
    this.store = store;
    this.courseStore = courseStore;
  }

  async requireLearner(accessToken) {
    const user = await this.auth.resolveSession(accessToken);
    if (!user) throw httpError(401, "Learner sign-in required");
    if (user.user_metadata?.role !== "learner" || user.user_metadata?.platform !== "faisready") {
      throw httpError(403, "This account is not a FAISReady learner account");
    }
    return user;
  }

  async activate({ accessToken, activationCode } = {}) {
    const user = await this.requireLearner(accessToken);
    return this.fulfillment.activate({
      email: user.email,
      activationCode,
      learnerUserId: user.id,
    });
  }

  async listCourses({ accessToken } = {}) {
    const user = await this.requireLearner(accessToken);
    return {
      learner: { id: user.id, email: user.email },
      courses: await this.store.listActiveCourses(user.id),
    };
  }

  async getCourseAsset({ accessToken, courseId } = {}) {
    const user = await this.requireLearner(accessToken);
    const allowed = await this.store.hasActiveEntitlement(user.id, courseId);
    if (!allowed) throw httpError(403, "An active course entitlement is required");
    return this.courseStore.getCourseAsset(courseId);
  }
}
