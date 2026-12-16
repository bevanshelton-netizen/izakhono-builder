export const isProvisionerOperator = (user, allowedUserIds = []) =>
  Boolean(user?.id && Array.isArray(allowedUserIds) && allowedUserIds.includes(user.id));

export const safeErrorCode = (error) => {
  const code = typeof error?.code === 'string' && /^[A-Z0-9_]{1,64}$/.test(error.code)
    ? error.code
    : 'INTERNAL_ERROR';
  return code;
};
