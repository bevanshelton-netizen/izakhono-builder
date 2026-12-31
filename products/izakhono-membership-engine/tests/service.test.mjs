import test from "node:test";
import assert from "node:assert/strict";
import { createMembershipService } from "../src/service.mjs";

function fixture() {
  const db = { tenants:[], plans:[], members:[], listings:[], subscriptions:[], events:[], audits:[], tenantSettings:{} };
  const repository = {
    async createTenant(x){ const row={id:"t1",...x}; db.tenants.push(row); return row; },
    async getTenant({tenantId}){ return db.tenants.find(x=>x.id===tenantId)||{id:tenantId,status:"active",settings:db.tenantSettings}; },
    async createPlan(x){ const row={id:"p"+(db.plans.length+1),...x}; db.plans.push(row); return row; },
    async getPlan({tenantId,planId}){ return db.plans.find(x=>x.tenantId===tenantId&&x.id===planId)||null; },
    async updatePlan({tenantId,planId,...patch}){ const row=await this.getPlan({tenantId,planId}); if(row)Object.assign(row,patch); return row; },
    async createMember(x){ const row={id:"m"+(db.members.length+1),...x}; db.members.push(row); return row; },
    async getMember({tenantId,memberId}){ return db.members.find(x=>x.tenantId===tenantId&&x.id===memberId)||null; },
    async updateMember({tenantId,memberId,...patch}){ const row=await this.getMember({tenantId,memberId}); if(row)Object.assign(row,patch); return row; },
    async createListing(x){ const row={id:"l"+(db.listings.length+1),...x}; db.listings.push(row); return row; },
    async getListing({tenantId,listingId}){ return db.listings.find(x=>x.tenantId===tenantId&&x.id===listingId)||null; },
    async updateListing({tenantId,listingId,...patch}){ const row=await this.getListing({tenantId,listingId}); Object.assign(row,patch); return row; },
    async createSubscription(x){ const row={id:"s"+(db.subscriptions.length+1),amountMinor:49900,currency:"ZAR",...x}; db.subscriptions.push(row); return row; },
    async getSubscription({tenantId,subscriptionId}){ return db.subscriptions.find(x=>x.tenantId===tenantId&&x.id===subscriptionId)||null; },
    async saveSubscription({tenantId,subscriptionId,patch}){ const row=await this.getSubscription({tenantId,subscriptionId}); Object.assign(row,patch); return row; },
    async findPaymentEvent({provider,providerEventId}){ return db.events.find(x=>x.provider===provider&&x.providerEventId===providerEventId)||null; },
    async recordPaymentEvent(x){ const row={id:"e1",...x}; db.events.push(row); return row; },
    async writeAudit(x){ db.audits.push(x); }
  };
  const paymentVerifier = { async verify(raw){ if(raw.signature!=="valid") throw new Error("DENIED: invalid provider signature"); return {tenantId:"t1",subscriptionId:"s1",provider:"ikhokha",providerEventId:raw.id,amountMinor:49900,currency:"ZAR",payloadDigest:"b".repeat(64),eventType:"payment.succeeded"}; } };
  return { db, repository, service:createMembershipService({repository,paymentVerifier,clock:()=> "2026-12-31T00:00:00.000Z"}) };
}

test("tenant creation requires platform owner and writes audit", async()=>{
  const {db,service}=fixture();
  await assert.rejects(service.createTenant({principal:{subject:"u1"},legalName:"Acme",displayName:"Acme",slug:"acme"}),/platform owner/);
  const tenant=await service.createTenant({principal:{subject:"owner-1",platformRole:"platform_owner"},legalName:"Acme Pty",displayName:"Acme",slug:"acme"});
  assert.equal(tenant.status,"pending");
  assert.equal(db.audits[0].action,"tenant.create");
});

test("plan and member operations enforce tenant roles", async()=>{
  const {service}=fixture();
  const admin={subject:"u1",tenantId:"t1",roles:["tenant_admin"]};
  const plan=await service.createPlan({principal:admin,tenantId:"t1",plan:{name:"Standard",amountMinor:49900,currency:"ZAR",interval:"monthly"}});
  assert.equal(plan.status,"draft");
  const member=await service.enrollMember({principal:admin,tenantId:"t1",member:{email:"HELLO@example.com",displayName:"Hello"}});
  assert.equal(member.emailNormalized,"hello@example.com");
  await assert.rejects(service.createPlan({principal:{...admin,tenantId:"t2"},tenantId:"t1",plan:{name:"x",amountMinor:0,currency:"ZAR",interval:"once"}}),/tenant context mismatch/);
});

test("listing is private until moderator approves it", async()=>{
  const {service}=fixture();
  const admin={subject:"u1",tenantId:"t1",roles:["tenant_admin"]};
  const listing=await service.createListing({principal:admin,tenantId:"t1",listing:{name:"Builders Guild"}});
  assert.equal(await service.getPublicListing({tenantId:"t1",listingId:listing.id}),null);
  await service.moderateListing({principal:admin,tenantId:"t1",listingId:listing.id,decision:"approved"});
  assert.equal((await service.getPublicListing({tenantId:"t1",listingId:listing.id})).visibility,"public");
});

test("payment processing requires verified iKhokha event and is idempotent", async()=>{
  const {db,service}=fixture();
  await service.createSubscription({principal:{subject:"u1",tenantId:"t1",roles:["tenant_admin"]},tenantId:"t1",memberId:"m1",planId:"p1"});
  await assert.rejects(service.processVerifiedPayment({id:"evt-1",signature:"bad"}),/invalid provider signature/);
  const first=await service.processVerifiedPayment({id:"evt-1",signature:"valid"});
  assert.equal(first.duplicate,false);
  assert.equal(first.subscription.status,"active");
  const second=await service.processVerifiedPayment({id:"evt-1",signature:"valid"});
  assert.equal(second.duplicate,true);
  assert.equal(db.events.length,1);
});


test("EDU-BUILD disables generic membership billing and exposes only approved workplace partners", async()=>{
  const {db,service}=fixture();
  db.tenantSettings={
    membershipSubscriptionsEnabled:false,
    allowedMemberCategories:["applicant","student","staff","workplace-partner","alumnus"],
    publicDirectoryEnabled:true,
    publicStudentDirectory:false,
    publicListingMemberCategories:["workplace-partner"],
    workplacePartnerDirectoryRequiresConsent:true
  };
  const admin={subject:"edu-admin",tenantId:"t1",roles:["tenant_admin"]};
  await assert.rejects(service.createPlan({principal:admin,tenantId:"t1",plan:{name:"Tuition",amountMinor:250000,currency:"ZAR",interval:"once"}}),/subscriptions are disabled/);
  const student=await service.enrollMember({principal:admin,tenantId:"t1",member:{email:"student@example.org",displayName:"Student",memberCategory:"student"}});
  await assert.rejects(service.createListing({principal:admin,tenantId:"t1",listing:{name:"Student profile",ownerMemberId:student.id}}),/public directory/);
  const partner=await service.enrollMember({principal:admin,tenantId:"t1",member:{email:"partner@example.org",displayName:"Workplace Partner",memberCategory:"workplace-partner"}});
  await service.approveMember({principal:admin,tenantId:"t1",memberId:partner.id});
  await assert.rejects(service.createListing({principal:admin,tenantId:"t1",listing:{name:"Partner without consent",ownerMemberId:partner.id}}),/explicit workplace partner directory consent/);
  const listing=await service.createListing({principal:admin,tenantId:"t1",listing:{name:"Approved Workplace Partner",ownerMemberId:partner.id,directoryConsent:true}});
  await service.moderateListing({principal:admin,tenantId:"t1",listingId:listing.id,decision:"approved"});
  assert.equal((await service.getPublicListing({tenantId:"t1",listingId:listing.id})).id,listing.id);
});

test("public directory stays closed for inactive tenants", async()=>{
  const {db,service}=fixture();
  db.tenants.push({id:"t1",status:"suspended",settings:{publicDirectoryEnabled:true}});
  const admin={subject:"u1",tenantId:"t1",roles:["tenant_admin"]};
  const listing=await service.createListing({principal:admin,tenantId:"t1",listing:{name:"Example"}});
  await service.moderateListing({principal:admin,tenantId:"t1",listingId:listing.id,decision:"approved"});
  assert.equal(await service.getPublicListing({tenantId:"t1",listingId:listing.id}),null);
});


test("plan publication is explicit and disabled for tenants without membership subscriptions", async()=>{
  const {db,service}=fixture();
  const admin={subject:"u1",tenantId:"t1",roles:["tenant_admin"]};
  const plan=await service.createPlan({principal:admin,tenantId:"t1",plan:{name:"Standard",amountMinor:49900,currency:"ZAR",interval:"monthly"}});
  const active=await service.publishPlan({principal:admin,tenantId:"t1",planId:plan.id});
  assert.equal(active.status,"active");
  db.tenantSettings={membershipSubscriptionsEnabled:false};
  await assert.rejects(service.publishPlan({principal:admin,tenantId:"t1",planId:plan.id}),/subscriptions are disabled/);
});
