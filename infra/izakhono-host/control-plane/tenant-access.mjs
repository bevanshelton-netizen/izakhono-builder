// Authorization policy only. Persistence and tenant/project APIs are intentionally not enabled yet.
export function canAccessTenant(principal, tenantId) {
  if (!principal || typeof tenantId !== "string" || tenantId.trim() === "") return false;
  return Array.isArray(principal.tenantIds) && principal.tenantIds.includes(tenantId);
}

export function canAccessProject(principal, project) {
  if (!project || typeof project.tenantId !== "string" || typeof project.id !== "string") return false;
  if (!canAccessTenant(principal, project.tenantId)) return false;
  if (Array.isArray(principal.projectIds) && principal.projectIds.length > 0) {
    return principal.projectIds.includes(project.id);
  }
  return true;
}

export function assertTenantScope(principal, tenantId) {
  if (!canAccessTenant(principal, tenantId)) {
    const error = new Error("tenant-scope-denied");
    error.code = "TENANT_SCOPE_DENIED";
    throw error;
  }
}

export function assertProjectScope(principal, project) {
  if (!canAccessProject(principal, project)) {
    const error = new Error("project-scope-denied");
    error.code = "PROJECT_SCOPE_DENIED";
    throw error;
  }
}
