export function generateCampaign(body = {}) {
  const brief = String(body.brief || "").trim();
  if (!brief) return { status: 400, body: { ok: false, error: "instruction_required" } };
  if (brief.length > 4000) return { status: 413, body: { ok: false, error: "brief_too_long" } };

  const brand = String(body.brand || "IZAKHONO").trim().slice(0, 80) || "IZAKHONO";
  const channels = Array.isArray(body.channels)
    ? body.channels.filter(value => typeof value === "string").slice(0, 8).map(value => value.slice(0, 40))
    : ["Instagram", "Facebook", "WhatsApp", "Web"];
  const mode = body.mode || "campaign";
  if (!["campaign", "view"].includes(mode)) {
    return { status: 400, body: { ok: false, error: "invalid_mode" } };
  }

  const lower = brief.toLowerCase();
  if (mode === "view") {
    const view = /build|create|launch|should|recommend|best|priority|focus|first|strategy|model/.test(lower)
      ? "Make IZAKHONO the operating system around the opportunity, not another isolated app. Prioritize the smallest revenue-producing workflow, connect payment + customer capture + delivery, then instrument it before adding more features."
      : "The strongest default is to turn the request into one measurable commercial workflow: objective → offer → audience → acquisition → conversion → delivery → measurement.";
    return {
      status: 200,
      body: {
        ok: true,
        mode,
        engine: "IZAKHONO Creator Studio — planning template",
        title: "IZAKHONO's View",
        answer: view,
        priorities: [
          "1. Define the business outcome and one primary customer action.",
          "2. Build the shortest end-to-end workflow that can produce that outcome.",
          "3. Connect owned IZAKHONO infrastructure first; keep external services replaceable.",
          "4. Add payment, CRM/lead capture and WhatsApp where relevant.",
          "5. Measure conversion and repurpose successful outputs automatically."
        ],
        recommendedAction: "NEXT STEP: " + brief,
        workflow: ["decide", "plan", "build", "connect", "measure", "improve"]
      }
    };
  }

  const school = /school|uniform|matric|learner/.test(lower);
  const product = /product|launch|sell|offer|store|catalogue/.test(lower);
  const lead = /lead|quote|enquir|book|contact/.test(lower);
  const title = school ? "School Uniform Campaign 2027" : product ? "Product Launch Campaign" : lead ? "Lead Generation Campaign" : "Brand Growth Campaign";
  const audience = school
    ? "Schools, principals, procurement teams, parents and learners"
    : lead
      ? "High-intent prospects who need the offered service or product"
      : "Prospects who value quality, African relevance and dependable delivery";
  const headline = school
    ? "Dress the future. Order your 2027 school uniforms now."
    : product
      ? "Turn your next launch into a campaign people can act on."
      : "Build attention. Build trust. Build the business.";
  const cta = school
    ? "REQUEST THE 2027 SCHOOL UNIFORM CATALOGUE"
    : lead
      ? "REQUEST A QUOTE ON WHATSAPP"
      : "START YOUR CAMPAIGN TODAY";
  const copy = brand + " turns one clear idea into a connected commercial campaign. " +
    brief.charAt(0).toUpperCase() + brief.slice(1).replace(/[.!?]+$/, "") +
    ". Make the message clear, the offer compelling and the next action simple.";
  const video = "15–30s vertical ad\nScene 1: Pattern-breaking opening with the strongest product/benefit.\nScene 2: Show quality, proof and real-world use.\nScene 3: State the offer and why it matters now.\nScene 4: " + cta + ".\nVoice: confident, African, professional, energetic.";
  const image = "Hero visual direction: premium commercial photography, authentic African context, strong subject focus, clean negative space for headline, " +
    (school ? "school-ready uniforms and diverse learners" : "the product/service as the hero") +
    ", editorial lighting, mobile-first composition.";
  const landing = "Hero: " + headline + "\nProof: quality • reliability • African relevance\nOffer: " + copy +
    "\nSections: benefits → proof → products/services → FAQ → WhatsApp CTA\nPrimary CTA: " + cta;
  const whatsapp = "Greeting: Hi! Thanks for contacting " + brand + ". 👋\nQualification: What product/service are you interested in?\nNeed: When do you need it?\nNext step: I can send the catalogue/quote and help you place the order.";
  const social = channels.map(channel => channel + ": Hook → benefit → proof → " + cta + " → 3–5 relevant hashtags").join("\n");
  return {
    status: 200,
    body: {
      ok: true,
      mode: "campaign",
      engine: "IZAKHONO Creator Studio — campaign drafting template",
      generatedAt: new Date().toISOString(),
      brief,
      title,
      audience,
      headline,
      cta,
      copy,
      assets: {
        video,
        image,
        landing,
        whatsapp,
        social,
        seo: title + " | " + brand
      },
      workflow: ["brief", "plan", "write", "design", "prepare", "review", "publish separately", "measure separately"],
      channels
    }
  };
}
