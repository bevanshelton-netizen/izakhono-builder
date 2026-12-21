# IZA RIDE — Provider, Driver, Vehicle & Service Compliance Standard

**Version:** 1.0  
**Status:** Implementation specification; legal and operational validation required before commercial activation.  
**System of record:** IZAKHONO NAV provider registry.  
**Rule:** Application is not approval. No dispatch unless the provider, assigned driver, assigned vehicle, service category and required evidence are all current and approved.

## 1. Registration entities

Maintain separate linked records; do not collapse them into one provider profile:

1. **Provider** — individual operator, fleet owner, company or specialist transport provider.
2. **Driver** — every natural person who may drive. One driver account per person; no account sharing or undisclosed substitutes.
3. **Vehicle** — every vehicle separately identified by registration number and VIN/chassis number.
4. **Service offering** — each category and operating area the provider seeks approval for.
5. **Evidence item** — document/inspection evidence, issuer, reference, issue/expiry dates, verification result and reviewer/audit trail.
6. **Agreement** — current provider agreement, service-level terms and accepted policy version.

A provider may own or lawfully operate multiple vehicles and employ multiple drivers. Every driver-to-vehicle assignment must be explicit and auditable.

## 2. Provider evidence

Collect only what is necessary for the applicant type and service:

- Individual identity and verified contact channel.
- For a business: legal name, registration identifier and authorised representative evidence where applicable.
- Proof of authority to supply the service and operate/use listed vehicles.
- Tax information only where legally or commercially required.
- Verified payout account belonging to the contracting provider, subject to payment-provider requirements.
- Current provider agreement, service-level agreement and code-of-conduct acceptance.
- Operations and incident contact.
- Driver and vehicle roster for fleet operators.

Do not require company registration from a genuine individual operator where it is not legally required. Do not treat tax status or bank-account verification as a substitute for transport authority, insurance or safety checks.

## 3. Driver evidence

For every driver:

- Accepted identity document and identity verification outcome.
- Verified mobile number and contact channel.
- Valid driving licence for the vehicle class.
- Professional driving permit or other professional authorisation where applicable to the service and required by law.
- Legally permissible background/suitability screening, with required notice, lawful basis and consent where applicable.
- Driver photograph for account security and trip identification, with controlled access.
- Emergency contact and signed driver terms.
- Training/competency evidence where required for the category (for example, accessibility assistance).

The driver physically performing a trip must match the approved driver assigned to that trip. No borrowed accounts, shared credentials or unapproved substitutions.

## 4. Vehicle evidence

Register every vehicle separately:

- Registration number, VIN/chassis number, make, model, year, colour and vehicle class.
- Registration certificate or other accepted proof of ownership / lawful authority to use the vehicle.
- Current vehicle licence evidence.
- Roadworthy certificate or test evidence where legally required.
- Insurance schedule/certificate explicitly covering the intended passenger/commercial transport use and the relevant use case.
- Applicable operating licence, permit, route authority or other transport authorisation.
- Seating capacity and seatbelt count, verified against lawful vehicle configuration.
- Inspection record, dated photographs and defects/reinspection history.
- Service-category eligibility and approved operating area.

A vehicle is not eligible merely because it is licensed for ordinary private use. The insurance and operating-authority checks must match the actual intended service.

## 5. Vehicle inspection

Inspection must record pass, fail, not applicable or unable to verify for each item:

- Tyres, tread, sidewalls, wheels and wheel security.
- Service brakes, parking brake and brake warnings.
- Steering, suspension and visible structural condition.
- Headlamps, brake lamps, indicators, hazard lamps and reflectors.
- Windscreen, wipers, washers, mirrors and visibility.
- Doors, locks, windows and safe passenger entry/exit.
- Seatbelts and seats for every approved passenger position.
- Airbags and safety warning indicators where fitted.
- Fuel/energy leaks, fluid leaks, exhaust and obvious mechanical hazards.
- Interior cleanliness, ventilation and passenger compartment condition.
- Required safety equipment and emergency access.
- Child restraints or accessibility equipment where the service promises them.

**Critical fail:** any defect reasonably affecting safe operation, occupant protection, lawful operation or passenger access. Critical fail blocks activation immediately. Repairs require recorded evidence and reinspection; an administrator cannot waive a safety-critical failure.

Inspection outcome must include inspector identity, date/time, odometer where available, vehicle identity, evidence references, defects, decision and next due date. A photograph-only self-declaration is not a substitute for an inspection where physical inspection is required by policy or law.

## 6. Service-category approval

Each vehicle must be approved for each category separately.

- **Standard:** passenger vehicle, lawful passenger capacity, required insurance/authority, safe condition.
- **Executive:** Standard requirements plus higher presentation/interior condition and category-specific vehicle criteria.
- **Shared:** Standard requirements plus verified seat count, passenger allocation rules and safe boarding arrangements.
- **Access:** appropriate accessible configuration, safe securement/boarding arrangements and trained driver where the service claims those capabilities.
- **Airport:** relevant passenger-transport authority, luggage capacity and declared service/operating area.
- **Business:** professional presentation, verified provider details and ability to meet agreed invoicing/service requirements.

Vehicle age limits, inspection intervals, minimum insurance limits, exact category specifications and fare/service rules must be set in a separately versioned commercial schedule after legal, actuarial and operational review. Do not invent a universal vehicle-age limit or insurance amount in code.

## 7. NAV radio / phone-optional capability

No additional hardware is required. Phone-free driver operation is an optional capability approval, not a general vehicle approval.

Record and test:
- compatible built-in radio/infotainment browser or approved native integration;
- working in-car microphone and speakers;
- independent vehicle GPS/location capability;
- independent internet connectivity;
- supported NAV client and authenticated vehicle session;
- spoken trip prompts and safe voice interaction;
- tested backend emergency event and responder acknowledgement path.

If any capability is absent, the vehicle may only use another separately approved driver interface. Never label it phone-free. Do not require screen interaction while moving. A demo SOS button, dialler, share sheet or visual animation is not an emergency integration.

## 8. Status model and dispatch gate

Allowed states: DRAFT, SUBMITTED, UNDER_REVIEW, INSPECTION_REQUIRED, CONDITIONAL, APPROVED, ACTIVE, SUSPENDED, REJECTED, EXPIRED.

- SUBMITTED / UNDER_REVIEW / INSPECTION_REQUIRED: not dispatchable.
- CONDITIONAL: not dispatchable unless an explicitly defined, legally permissible non-safety condition is outstanding and a signed policy grants narrow scope. Never conditionalise missing legal authority, identity, insurance, roadworthiness or safety inspection.
- APPROVED: all evidence and category checks pass; activation may follow.
- ACTIVE: dispatch eligible only while all linked provider, driver, vehicle, category, agreement and NAV credentials remain current.
- SUSPENDED / REJECTED / EXPIRED: no new assignments; active-trip safety handling follows incident procedures.

Every dispatch decision must re-check current eligibility, not rely solely on a stale cached approval. Any missing, expired, revoked, mismatched or unverifiable mandatory evidence fails closed.

## 9. Renewal and monitoring

- Track expiry dates and notify providers before expiry.
- Recheck evidence at expiry and at policy-defined renewal intervals.
- Reinspect after a serious incident, material vehicle change, safety complaint or authority request.
- Reverify driver identity after account takeover indicators or material identity changes.
- Monitor verified complaints, incidents, cancellations, service quality and SLA performance.
- Preserve decision history and evidence references for audit.
- Suspend only through authorised, recorded decisions; provide a review/appeal route where appropriate.
- Never make permanent punitive decisions solely from an opaque automated risk score.

## 10. Privacy and security

- Apply POPIA and other applicable privacy requirements; confirm lawful basis, notices, purpose limitation, access controls, retention/deletion schedule and operator contracts before collecting personal or biometric data.
- Prefer verification outcomes and document references over copying raw identity documents into operational systems.
- Encrypt sensitive evidence in transit and at rest; separate document storage from ordinary trip records.
- Do not expose ID numbers, residential addresses, bank details or screening reports to passengers or drivers.
- Record who accessed, changed or approved evidence.
- Never put identity documents, biometric templates, access tokens or full payment details in logs.

## 11. Legal validation gate — South Africa

Before commercial launch, qualified South African transport/legal compliance review must map each service category and operating area to the current applicable national, provincial and municipal requirements, including the National Land Transport Act and regulations as amended, operating licence/permit requirements, professional driving permit requirements, vehicle roadworthiness/licensing, insurance and e-hailing/platform obligations. Record the exact legal source, applicability, evidence required, reviewer and review date in the compliance matrix.

This specification is an internal product-control baseline, not legal advice and not a declaration that any applicant is legally authorised. Requirements must be revalidated when law, regulations, permit conditions or operating areas change.

## 12. Non-waivable controls

1. No verified driver, no trip.
2. No approved vehicle, no trip.
3. No current insurance and applicable operating authority, no trip.
4. No category approval, no trip in that category.
5. No current NAV approval and credentials, no provider dispatch.
6. No silent driver or vehicle substitution.
7. No unsafe vehicle override.
8. No claim of phone-free capability without a successful vehicle capability test.
9. No emergency success claim without authenticated backend acknowledgement.
10. Every approval, suspension, override and reactivation is attributable and auditable.
