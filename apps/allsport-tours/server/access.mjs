const permissions=Object.freeze({
  OWNER:new Set(["*"]),
  OPERATIONS_ADMIN:new Set(["dashboard:read","suppliers:read","suppliers:create","packages:read","events:read","destinations:read","approvals:read","groups:read","travellers:read","safety:read","support:read","reports:read"]),
  TRAVEL_CONSULTANT:new Set(["dashboard:read","suppliers:read","packages:read","events:read","destinations:read","enquiries:read","quotes:read","quotes:write","groups:read"]),
  SUPPLIER_REVIEWER:new Set(["dashboard:read","suppliers:read","suppliers:evidence:review","ticket-rights:read"]),
  FINANCE:new Set(["dashboard:read","quotes:read","finance:read","payments:read","reconciliation:read","groups:read"]),
  CUSTOMER_SUPPORT:new Set(["dashboard:read","customers:read","support:read","support:write"]),
  SAFETY_OFFICER:new Set(["dashboard:read","travellers:read","safety:read","safety:write"]),
  CONTENT_EDITOR:new Set(["content:read","content:write","events:read","destinations:read"]),
  SUPPLIER_USER:new Set(["supplier:self:read","supplier:self:write"]),
  CUSTOMER:new Set(["customer:self:read","customer:self:write"]),
  GROUP_ORGANISER:new Set(["group:self:read","group:self:write"])
});
export function can(roles,permission){
  const list=Array.isArray(roles)?roles:[];
  return list.some(role=>permissions[role]?.has("*")||permissions[role]?.has(permission));
}
export function assertPermission(roles,permission){
  if(!can(roles,permission))throw Object.assign(new Error("permission_denied"),{status:403,code:"FORBIDDEN"});
}
export function assertOwner(roles){
  if(!Array.isArray(roles)||!roles.includes("OWNER"))throw Object.assign(new Error("owner_approval_required"),{status:403,code:"OWNER_REQUIRED"});
}
export function allowedRoles(){return Object.keys(permissions);}
