# Compliance and operations baseline — South Africa

## Release boundary
The initial public site is informational only. It does not create accounts, collect debtor personal information, accept payments, issue demands, make legal determinations or initiate collection activity. All sample data used in later development must be synthetic.

## Pre-collection legal and regulatory verification
Obtain written advice from South African counsel and confirm current requirements directly with the Council for Debt Collectors (CFDC), including:
- whether the company and each relevant director, officer, employee or agent must register;
- application requirements, fit-and-proper criteria, fees, renewals and ongoing duties;
- applicable tariff and cost rules;
- trust-account requirements, segregation, reconciliation and audit obligations;
- complaint handling, conduct rules, notices and record retention;
- the boundary between collection under mandate, legal practice and litigation;
- requirements and restrictions for purchasing, ceding or collecting acquired debt portfolios.

Do not describe the business as registered, accredited, licensed or approved unless the relevant status is verified from an authoritative record.

## Account acceptance gate
Every proposed account must be held in a pending-review state until all required evidence is checked:
1. Creditor identity and authority to instruct.
2. Executed written mandate and scope/expiry.
3. Original agreement, invoice, statement or other supporting record.
4. Principal, interest, fees and payment history reconciled.
5. Debtor identity and contact data source/lawful basis documented.
6. Prescription review by an authorised reviewer; uncertain cases blocked from automated contact.
7. Dispute, insolvency, deceased-estate, court-order and vulnerability flags reviewed.
8. Prior notices, communications and payments attached.
9. Conflict, duplicate and wrong-party checks completed.

## POPIA and information security
- Document purpose, lawful basis, operator/responsible-party roles and written operator terms.
- Collect only minimum necessary data; prohibit ID numbers and account details in public enquiry forms.
- Enforce MFA, least privilege, tenant isolation, encryption in transit/at rest, secret management and access reviews.
- Maintain immutable audit events for access, exports, changes, communications, payments and overrides.
- Set retention and secure-deletion schedules; support access, correction, objection and complaint workflows.
- Establish incident response, breach assessment and notification procedures.
- No advertising trackers, profiling, ad IDs or third-party analytics beacons.

## Contact and conduct controls
- Record approved contact channels, time windows, consent/objection restrictions and contact history.
- Do not use threats, harassment, public disclosure, misleading legal language or repeated unreasonable contact.
- Route all disputes and complaints to a human review queue; pause relevant automated contact while the dispute is assessed.
- Do not represent that legal action, judgment, attachment or credit-bureau listing has occurred unless verified and lawfully authorised.
- Payment arrangements and settlements require documented creditor authority and confirmation to the debtor.

## Payment controls
- No card or bank details stored in the application.
- Payment processing must use a properly contracted payment provider and its hosted/tokenised flow.
- Reconcile provider references to creditor ledger entries; retain settlement evidence and exception queues.
- Separate creditor funds from operating funds wherever trust-account rules require it.
- Never calculate or add collection fees automatically until applicable rules and the mandate are legally verified.

## Production release gates
A production launch requires all of the following:
- written legal and CFDC compliance sign-off;
- verified registration status where required;
- approved trust-account and independent audit arrangements where required;
- signed creditor mandate templates and operational procedures;
- POPIA impact/risk assessment and operator agreements;
- security test, penetration test remediation and access-control review;
- backup and restore test with evidence;
- dispute, complaint, prescription and vulnerable-person handling tests;
- end-to-end reconciliation and creditor acceptance tests;
- DNS, HTTPS and intended-content checks on the actual public domain.

Until these gates pass, the platform remains a development/demo system using synthetic data.
