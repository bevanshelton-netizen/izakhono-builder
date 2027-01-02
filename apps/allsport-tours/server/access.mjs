const permissions=Object.freeze({
  OWNER:new Set(["*"]),
  OPERATIONS_ADMIN:new Set(["dashboard:read","suppliers:read","suppliers:create","suppliers:transition","packages:read","packages:gates:write","events:read","destinations:read","approvals:read","groups:read","travellers:read","safety:read","support:read","reports:read"]),
  TRAVEL_CONSULTANT:new Set(["dashboard:read","suppliers:read","packages:read","events:read","destinations:read","enquiries:read","quotes:read","quotes:write","groups:read"]),
  SUPPLIER_REVIEWER:new Set(["dashboard:read","packages:read","suppliers:read","suppliers:transition","suppliers:evidence:review","ticket-rights:verify","packages:gates:write","approvals:read"]),
  FINANCE:new Set(["dashboard:read","packages:read","quotes:read","finance:read","payments:read","reconciliation:read","groups:read","packages:gates:write","approvals:read"]),
  CUSTOMER_SUPPORT:new Set(["dashboard:read","customers:read","support:read","support:write"]),
  SAFETY_OFFICER:new Set(["dashboard:read","travellers:read","safety:read","safety:write"]),
  CONTENT_EDITOR:new Set(["content:read","content:write","events:read","destinations:read"]),
  SUPPLIER_USER:new Set(["supplier:self:read","supplier:self:write"]),
  CUSTOMER:new Set(["customer:self:read","customer:self:write"]),
  GROUP_ORGANISER:new Set(["group:self:read","group:self:write"])
});
const gateRoles=Object.freeze({
  event_authority:new Set(["OWNER","OPERATIONS_ADMIN"]),
  ticket_rights:new Set(["OWNER","SUPPLIER_REVIEWER"]),
  supplier_availability:new Set(["OWNER","OPERATIONS_ADMIN","SUPPLIER_REVIEWER"]),
  travel_components:new Set(["OWNER","OPERATIONS_ADMIN"]),
  visa_feasibility:new Set(["OWNER","OPERATIONS_ADMIN"]),
  insurance:new Set(["OWNER","SUPPLIER_REVIEWER"]),
  costing:new Set(["OWNER","FINANCE"]),
  customer_terms:new Set(["OWNER","OPERATIONS_ADMIN"]),
  payment_rails:new Set(["OWNER","FINANCE"]),
  owner_approval:new Set(["OWNER"])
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
export function canReviewGate(roles,gateKey){
  const list=Array.isArray(roles)?roles:[];
  return list.some(role=>gateRoles[gateKey]?.has(role));
}
export function assertGateReviewer(roles,gateKey){
  if(!canReviewGate(roles,gateKey))throw Object.assign(new Error("gate_reviewer_role_required"),{status:403,code:"GATE_REVIEW_FORBIDDEN"});
}
export function allowedRoles(){return Object.keys(permissions);}
