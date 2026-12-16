const OPERATOR_ROLES = new Set(['owner', 'admin', 'super_admin']);

export const isProvisionerOperator = (user) =>
  OPERATOR_ROLES.has(user?.app_metadata?.role);

export const safeErrorCode = (error) => {
  const code = typeof error?.code === 'string' && /^[A-Z0-9_]{1,64}$/.test(error.code)
    ? error.code
    : 'INTERNAL_ERROR';
  return code;
};
