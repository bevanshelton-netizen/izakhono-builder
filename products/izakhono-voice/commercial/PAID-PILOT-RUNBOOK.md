# IZAKHONO VOICE — Paid Pilot Runbook
**Internal build/operations document.** Do not publish or accept payment until production gates pass.

## 1. Commercial offer

Sell a managed inbound receptionist, not an unlimited generic AI bot. The first release answers routine questions from a customer-approved knowledge base, captures leads and appointment requests, and transfers to a human when required.

### Initial customer segments
1. Salons, barbers and beauty businesses.
2. Plumbers, electricians, appliance and vehicle repair services.
3. Property agencies and rental offices.
4. Guest houses, venues and small hospitality operators.
5. Training providers and education businesses.

Avoid medical, legal, financial advice, emergency dispatch and other high-impact workflows in the first pilot.

### Pricing tests
- South Africa hypothesis: R999/month plus R1,500 setup, with 100 AI minutes included.
- International hypothesis: US$79/month plus US$149 setup, with 100 AI minutes included.
- Do not publish these as final prices. Measure provider cost, onboarding labour, support load, payment fees, FX, taxes and churn first. Set a visible overage price before any customer uses paid overage.

Local competition already advertises R849/month plus usage in one comparison, R999/month for a 100-minute plan, and R1,450–R3,500/month with a R3,500 setup fee at another provider. Our offer must win on onboarding speed, business-specific accuracy, clear usage controls, human fallback and data portability—not an unsupported “cheapest” claim.

## 2. Demo call — sample only

**Opening notice:** “Hello, you’ve reached [Business Name]. I’m the automated assistant. I can help with opening hours, services and appointment requests. This call may be processed to handle your enquiry. Would you like me to continue?”

Use an appropriate recording notice only if recording is enabled and the customer's reviewed notice and lawful basis permit it. Recording is disabled by default.

**Caller:** “Are you open on Saturday?”
**Agent:** “I can check the business hours provided to me. The approved information says [verified hours]. Would you like to request an appointment?”

**Caller:** “Book me for 10.”
**Agent:** “I can record your preferred time, but I cannot confirm a booking unless the connected calendar confirms it. May I have your name and best contact number?”

**Caller:** “I need to speak to a person.”
**Agent:** “Certainly. I’ll try to connect you to the team now.” If transfer fails, capture a callback request and clearly say the team must confirm.

**Unknown question:** “I don't have confirmed information about that. I can take a message or connect you with the team.”

## 3. Required workflow

1. Business identity and authorised contact verified.
2. Business facts, services, prices, hours and FAQs approved by customer.
3. Call-routing authority and carrier/number ownership verified.
4. Privacy notice, lawful basis, operator terms, retention and data-subject request process agreed.
5. Recording off by default; if enabled, legal review and notice test required.
6. Human transfer and failed-transfer fallback configured.
7. Tenant data separation and FORTRESS audit events verified.
8. Usage cap and customer notification configured.
9. iKhokha account product access and live payment tested.
10. Real inbound end-to-end call, error handling and customer acceptance recorded.

## 4. Demo acceptance checklist

- [ ] Correct business greeting and identity.
- [ ] Approved FAQs answered accurately.
- [ ] Unknown information triggers safe fallback.
- [ ] Caller name/contact captured only where needed.
- [ ] Appointment request is not falsely described as confirmed.
- [ ] Human transfer succeeds.
- [ ] Failed transfer produces callback request.
- [ ] Caller can request a human at any time.
- [ ] No medical/legal/financial advice or emergency dispatch.
- [ ] Privacy notice and any recording notice tested.
- [ ] Call data is tenant-isolated and retained only for approved period.
- [ ] Usage is metered and capped.
- [ ] Payment status is verified from provider evidence, not browser redirect.
- [ ] Customer can export their data and request deletion.

## 5. Unit economics worksheet

For each customer, record:
- Monthly recurring fee (excluding VAT if applicable).
- Setup fee and onboarding labour hours.
- Inbound carrier minutes and number rental.
- Speech-to-text and text-to-speech cost.
- Model inference cost.
- Storage, database, hosting and monitoring cost.
- Payment processing and payout fees.
- Support time and refunds/chargebacks.
- Gross profit and contribution margin.

**Rule:** No unlimited usage until measured cost distributions and a fair-use policy support it. Pause or throttle at the disclosed limit rather than incur uncontrolled provider charges.

## 6. Sales validation without false claims

Before first public launch, run a controlled demonstration with owner-approved prospects. Do not claim integrations, language quality, 24/7 availability, accuracy rates, savings or booking completion unless tested and evidenced. Do not send bulk outreach or automated marketing calls. Record objections and willingness-to-pay; require a paid pilot order and settled payment as the commercial proof.

## 7. Exit criteria

Proceed beyond pilot only if at least three businesses pay and complete acceptance, there are no unresolved critical security/privacy failures, call transfer and failure paths pass, and measured contribution margin is positive after all variable and support costs.
