-- EDU-BUILD test tenant seed. No users, students, applications, programmes or payment credentials are created.
WITH tenant AS (
  INSERT INTO public.membership_tenants (
    slug, legal_name, display_name, status, brand, settings
  ) VALUES (
    'edu-build-institute-shelton-campuses',
    'EDU-BUILD INSTITUTE SHELTON CAMPUSES',
    'EDU-BUILD INSTITUTE SHELTON CAMPUSES',
    'pending',
    '{"primaryColor":"#14243A","secondaryColor":"#FFFFFF","accentColor":"#C5A15A","brandAssetsVerified":false}'::jsonb,
    '{
      "institutionType":"online-first-education-institution",
      "allowedMemberCategories":["workplace-partner"],
      "campusOwnedMemberCategories":["applicant","student","staff","alumnus"],
      "campusSystemProjectId":"tzjnhmrvqbisiegpgxcg",
      "campusSystemStatus":"inactive",
      "studentDataOwnership":"edu-build-campus-only",
      "membershipEngineStudentRecordsAllowed":false,
      "membershipSubscriptionsEnabled":false,
      "tuitionManagedByMembershipEngine":false,
      "studentFinanceSystem":"edu-build-campus",
      "paymentProvider":"ikhokha",
      "paymentAuthority":"edu-build-student-finance",
      "publicDirectoryEnabled":true,
      "publicStudentDirectory":false,
      "publicListingMemberCategories":["workplace-partner"],
      "workplacePartnerDirectoryRequiresConsent":true,
      "workplacePartnerDirectoryRequiresInstitutionalApproval":true,
      "programmeCataloguePublished":false,
      "programmePublicationRequiresEvidence":true,
      "programmeSpecificApprovalRequiredWhereApplicable":true,
      "studentRecordsPrivate":true,
      "staffRecordsPrivate":true,
      "partnerRecordsPrivate":true,
      "workplaceExperienceRequiresApprovedPartner":true,
      "workplaceExperienceRequiresSupervision":true,
      "workplaceExperienceRequiresEvidenceLogbook":true,
      "assessmentByAuthorisedPersonnel":true,
      "ownerAssignmentStatus":"awaiting-institutional-admin-claim",
      "institutionAdminEmail":"info@edubuildshelton.org.za",
      "adminClaimRequiresVerifiedEmail":true,
      "adminClaimRole":"tenant_admin",
      "adminClaimAllowedOnce":true
    }'::jsonb
  )
  ON CONFLICT (slug) DO NOTHING
  RETURNING id
)
INSERT INTO public.membership_audit_events (
  tenant_id, actor_subject, action, resource_type, outcome, metadata
)
SELECT
  id, 'system:izakhono-provisioner', 'tenant.bootstrap', 'tenant', 'allowed',
  '{"status":"pending","reason":"EDU-BUILD first institutional test tenant; no institutional admin assigned yet"}'::jsonb
FROM tenant;
