
const SUPABASE_URL=Deno.env.get("SUPABASE_URL")!;
const SERVICE=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const offers={"fais-re5":{"platform":"faisready","kind":"pay","icon":"shield","eyebrow":"IKHOKHA PAYMENT LINK","name":"FAISReady RE5","price":"R299","suffix":"once-off","mode":"PAY NOW","target":"https://pay.ikhokha.com/izakhono/buy/re5completeprepara","note":"90 days of RE5 preparation with direct secure checkout.","cta":"Pay securely"},"fais-bundle":{"platform":"faisready","kind":"pay","icon":"bolt","eyebrow":"BUNDLE · IKHOKHA PAYMENT LINK","name":"RE1 + RE5 Bundle","price":"R549","suffix":"once-off","mode":"PAY NOW","target":"https://pay.ikhokha.com/izakhono/buy/re5-and-re1-complete-p","note":"Two complete preparation tracks with 120 days access.","cta":"Get the bundle"},"webstart":{"platform":"webstart","kind":"start","icon":"window","eyebrow":"BUSINESS LAUNCH","name":"IZAKHONO WebStart","price":"From R999","suffix":"+ R99/month","mode":"START NOW","target":"https://yfawrenhudjomhnglfhq.supabase.co/functions/v1/izakhono-gateway?app=webstart&utm_source=revenue-sprint&utm_medium=owned&utm_campaign=launch-week","note":"Build, brand and publish a professional business website.","cta":"Start building"},"allegro":{"platform":"allegro","kind":"start","icon":"music","eyebrow":"CREATOR COMMERCE","name":"ALLEGRO Creator Launch","price":"From R299","suffix":"reservation","mode":"RESERVE NOW","target":"https://allegro-vibez.vercel.app/revenue?utm_source=izakhono-revenue&utm_medium=owned&utm_campaign=launch-week","note":"Creator, sponsor and founding launch packages with real lead capture.","cta":"Reserve a package"},"yenzanow":{"platform":"yenzanow","kind":"start","icon":"tools","eyebrow":"LOCAL SERVICES","name":"YenZaNow","price":"Book a Pro","suffix":"Johannesburg-first","mode":"BOOK NOW","target":"https://yenzanow.vercel.app/#book","note":"Send a real service request for plumbing, electrical, repairs and more.","cta":"Book a pro"},"matric":{"platform":"matric-rewrite","kind":"pre","icon":"cap","eyebrow":"LEARNER PIPELINE","name":"Matric Rewrite Academy","price":"From R250","suffix":"entry offer","mode":"EXPLORE NOW","target":"https://bevanshelton-netizen.github.io/Downloads/portfolio-growth/launch/?platform=matric-rewrite&utm_source=izakhono-revenue&utm_medium=owned&utm_campaign=lowest_hanging_fruit","note":"Start with the public Matric Rewrite pathway. Payment status is only shown where the destination confirms it.","cta":"Explore the offer"},"auto-ai":{"platform":"auto-ai","kind":"start","icon":"tools","eyebrow":"R99 VEHICLE SECOND OPINION","name":"AUTO AI","price":"R99","suffix":"entry offer","mode":"START NOW","target":"https://bevanshelton-netizen.github.io/Downloads/portfolio-growth/launch/?platform=auto-ai&utm_source=izakhono-revenue&utm_medium=owned&utm_campaign=lowest_hanging_fruit","note":"Get a second opinion on a vehicle repair quotation before you commit.","cta":"Check my repair quote"},"one-health":{"platform":"izakhono-one","kind":"start","icon":"bolt","eyebrow":"SME GROWTH ENTRY POINT","name":"IZAKHONO ONE Business Health Check","price":"Free","suffix":"3-minute check","mode":"START FREE","target":"https://yfawrenhudjomhnglfhq.supabase.co/functions/v1/izakhono-business-health?utm_source=izakhono-revenue&utm_medium=owned&utm_campaign=lowest_hanging_fruit","note":"Identify business gaps first, then move into IZAKHONO ONE where implementation support is needed.","cta":"Take the Health Check"},"crowne":{"platform":"crowne-hair","kind":"start","icon":"bolt","eyebrow":"BEAUTY COMMERCE","name":"CROWNÉ Hair","price":"Reserve","suffix":"your look","mode":"EXPLORE NOW","target":"https://bevanshelton-netizen.github.io/Downloads/hair/?utm_source=izakhono-revenue&utm_medium=owned&utm_campaign=lowest_hanging_fruit","note":"Explore premium hair products and use the available reservation route.","cta":"Explore CROWNÉ"}};
const html="<!doctype html>\n<html lang=\"en\">\n<head>\n<meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width,initial-scale=1\">\n<title>IZAKHONO Revenue Sprint — Offers</title>\n<meta name=\"description\" content=\"IZAKHONO offers, bookings and launch opportunities. Enquire, reserve or follow a secure payment link.\">\n<meta name=\"theme-color\" content=\"#06111c\">\n<meta property=\"og:type\" content=\"website\"><meta property=\"og:title\" content=\"IZAKHONO Revenue Sprint\">\n<meta property=\"og:description\" content=\"Offers and enquiries. Secure payment links where configured. Start now.\">\n<style>\n:root{--bg:#06111c;--bg2:#0a1725;--panel:rgba(13,28,43,.72);--line:rgba(255,255,255,.10);--text:#f6fbff;--muted:#9db0bf;--teal:#13c5c9;--gold:#e3bd55;--green:#28d17c;--violet:#8d6bff;--shadow:0 30px 90px rgba(0,0,0,.34)}\n*{box-sizing:border-box}html{scroll-behavior:smooth}body{margin:0;background:radial-gradient(circle at 12% -10%,rgba(19,197,201,.18),transparent 32%),radial-gradient(circle at 90% 6%,rgba(141,107,255,.12),transparent 27%),linear-gradient(180deg,#07111b,#07111b 45%,#040a10);color:var(--text);font-family:Inter,ui-sans-serif,system-ui,-apple-system,BlinkMacSystemFont,\"Segoe UI\",sans-serif;overflow-x:hidden}\na{text-decoration:none;color:inherit}button{font:inherit}.noise{position:fixed;inset:0;pointer-events:none;opacity:.035;background-image:url(\"data:image/svg+xml,%3Csvg viewBox='0 0 180 180' xmlns='http://www.w3.org/2000/svg'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='.9' numOctaves='2' stitchTiles='stitch'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23n)' opacity='.8'/%3E%3C/svg%3E\")}\n.nav{height:76px;padding:0 max(5vw,22px);display:flex;align-items:center;justify-content:space-between;border-bottom:1px solid var(--line);backdrop-filter:blur(18px);position:sticky;top:0;z-index:20;background:rgba(5,13,21,.78)}\n.logo{font-weight:1000;letter-spacing:-.05em;font-size:1.08rem}.logo span{color:var(--teal)}.navRight{display:flex;align-items:center;gap:10px}.live{display:flex;align-items:center;gap:7px;font-size:.74rem;font-weight:900;color:#b9ffd8;padding:7px 11px;border:1px solid rgba(40,209,124,.28);background:rgba(40,209,124,.09);border-radius:999px}.dot{width:7px;height:7px;background:var(--green);border-radius:50%;box-shadow:0 0 16px var(--green);animation:pulse 1.7s infinite}.shareBtn{border:1px solid var(--line);background:rgba(255,255,255,.06);color:#fff;border-radius:999px;padding:9px 13px;font-weight:850;cursor:pointer}\n.hero{max-width:1250px;margin:0 auto;padding:78px max(5vw,22px) 35px;position:relative}.heroGrid{display:grid;grid-template-columns:1.15fr .85fr;gap:34px;align-items:center}.eyebrow{display:inline-flex;align-items:center;gap:9px;color:#8cebed;font-size:.76rem;font-weight:950;letter-spacing:.15em;text-transform:uppercase}.eyebrow:before{content:\"\";width:28px;height:1px;background:linear-gradient(90deg,var(--teal),transparent)}\nh1{font-size:clamp(3.7rem,8.4vw,7.8rem);line-height:.84;letter-spacing:-.075em;margin:18px 0 25px;max-width:850px}h1 .accent{display:block;background:linear-gradient(90deg,#fff 0%,#78ecee 35%,#e4c56d 95%);-webkit-background-clip:text;background-clip:text;color:transparent}.lead{font-size:clamp(1.03rem,1.6vw,1.23rem);line-height:1.68;color:var(--muted);max-width:760px}.heroActions{display:flex;gap:11px;flex-wrap:wrap;margin-top:28px}.btn{display:inline-flex;align-items:center;gap:9px;padding:14px 18px;border-radius:14px;font-weight:950;border:1px solid var(--line)}.btn.primary{background:linear-gradient(135deg,var(--teal),#087c88);box-shadow:0 12px 32px rgba(19,197,201,.2)}.btn.secondary{background:rgba(255,255,255,.05)}\n.visual{position:relative;min-height:440px;display:grid;place-items:center}.orb{width:min(390px,78vw);aspect-ratio:1;border-radius:50%;background:radial-gradient(circle at 36% 28%,rgba(255,255,255,.32),transparent 10%),radial-gradient(circle at center,rgba(19,197,201,.36),rgba(141,107,255,.18) 40%,rgba(227,189,85,.06) 62%,transparent 68%);filter:drop-shadow(0 0 70px rgba(19,197,201,.2));animation:float 6s ease-in-out infinite}.floatCard{position:absolute;padding:14px 16px;border:1px solid var(--line);background:rgba(9,22,34,.74);backdrop-filter:blur(16px);border-radius:17px;box-shadow:var(--shadow);min-width:170px}.floatCard b{display:block;font-size:1.3rem}.floatCard span{font-size:.75rem;color:var(--muted)}.f1{left:0;top:55px;animation:float 5s ease-in-out infinite}.f2{right:0;bottom:48px;animation:float 5.7s ease-in-out infinite reverse}.f3{right:8%;top:20px;animation:float 6.2s ease-in-out infinite}.f4{left:8%;bottom:10px;animation:float 5.5s ease-in-out infinite reverse}\n.trust{max-width:1250px;margin:10px auto 0;padding:0 max(5vw,22px)}.trustInner{display:grid;grid-template-columns:repeat(4,1fr);border:1px solid var(--line);border-radius:20px;overflow:hidden;background:rgba(255,255,255,.035)}.trustItem{padding:18px;border-right:1px solid var(--line)}.trustItem:last-child{border:0}.trustItem strong{display:block;font-size:1.05rem}.trustItem span{color:var(--muted);font-size:.8rem}\n.marquee{margin-top:34px;overflow:hidden;border-block:1px solid var(--line);background:rgba(255,255,255,.025)}.track{display:flex;gap:42px;white-space:nowrap;width:max-content;padding:13px 0;font-size:.74rem;font-weight:900;letter-spacing:.12em;color:#7fdfe3;animation:scroll 22s linear infinite}.track span:after{content:\"•\";margin-left:42px;color:var(--gold)}\n.section{max-width:1250px;margin:0 auto;padding:72px max(5vw,22px) 0}.sectionHead{display:flex;justify-content:space-between;gap:22px;align-items:flex-end;margin-bottom:22px}.sectionHead h2{font-size:clamp(2.2rem,4vw,3.7rem);letter-spacing:-.05em;margin:4px 0 0}.sectionHead p{max-width:520px;color:var(--muted);line-height:1.55;margin:0}\n.offerGrid{display:grid;grid-template-columns:repeat(3,1fr);gap:16px}.offerGrid.two{grid-template-columns:repeat(2,1fr)}.offer{position:relative;overflow:hidden;border:1px solid var(--line);border-radius:24px;background:linear-gradient(180deg,rgba(255,255,255,.065),rgba(255,255,255,.025));padding:21px;min-height:340px;display:flex;flex-direction:column;transition:.22s ease;box-shadow:0 18px 50px rgba(0,0,0,.12)}.offer:hover{transform:translateY(-5px);border-color:rgba(19,197,201,.34);box-shadow:0 28px 70px rgba(0,0,0,.24)}.offer.pay{background:linear-gradient(180deg,rgba(40,209,124,.10),rgba(255,255,255,.025));border-color:rgba(40,209,124,.25)}.offer.pre{border-color:rgba(227,189,85,.22)}\n.offerGlow{position:absolute;width:160px;height:160px;border-radius:50%;background:rgba(19,197,201,.12);filter:blur(42px);top:-80px;right:-50px}.pay .offerGlow{background:rgba(40,209,124,.16)}.pre .offerGlow{background:rgba(227,189,85,.12)}.offerTop{display:flex;justify-content:space-between;align-items:center;position:relative}.icon{width:44px;height:44px;border-radius:14px;display:grid;place-items:center;background:rgba(19,197,201,.10);border:1px solid rgba(19,197,201,.15)}.icon svg{width:22px;height:22px;fill:none;stroke:#87f0f2;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round}.pay .icon{background:rgba(40,209,124,.10)}.pay .icon svg{stroke:#92ffc1}.state{font-size:.68rem;font-weight:1000;letter-spacing:.09em;padding:6px 8px;border-radius:999px;background:rgba(255,255,255,.06);color:#dce7ed}.pay .state{background:rgba(40,209,124,.11);color:#b7ffd4}.pre .state{background:rgba(227,189,85,.10);color:#ffe5a1}\n.mini{font-size:.68rem;font-weight:950;letter-spacing:.12em;color:#72dce0;margin-top:24px}.offer h3{font-size:1.38rem;margin:8px 0 8px}.price{font-size:2.6rem;font-weight:1000;letter-spacing:-.06em}.price small{font-size:.72rem;color:var(--muted);font-weight:800;letter-spacing:0}.offer p{color:var(--muted);line-height:1.52;margin:13px 0 22px}.offerCta{margin-top:auto;display:flex;align-items:center;justify-content:space-between;border-radius:14px;padding:13px 14px;background:linear-gradient(135deg,var(--teal),#087c88);font-weight:950}.pay .offerCta{background:linear-gradient(135deg,#21b66a,#28d17c);color:#02160b}.pre .offerCta{background:rgba(255,255,255,.07);border:1px solid var(--line)}\n.truth{max-width:1250px;margin:72px auto 0;padding:0 max(5vw,22px)}.truthBox{display:grid;grid-template-columns:.75fr 1.25fr;gap:28px;padding:29px;border-radius:24px;border:1px solid rgba(227,189,85,.2);background:linear-gradient(135deg,rgba(227,189,85,.09),rgba(255,255,255,.025))}.truthBox .big{font-size:clamp(2rem,4vw,3.5rem);font-weight:1000;letter-spacing:-.05em}.truthBox p{color:var(--muted);line-height:1.65;margin:0}\n.footer{max-width:1250px;margin:72px auto 0;padding:28px max(5vw,22px) 48px;border-top:1px solid var(--line);display:flex;justify-content:space-between;gap:20px;color:#6f8494;font-size:.8rem}.fab{position:fixed;right:18px;bottom:18px;width:54px;height:54px;border:1px solid rgba(255,255,255,.16);background:linear-gradient(135deg,var(--teal),#0a7b86);color:#fff;border-radius:50%;display:grid;place-items:center;box-shadow:0 18px 44px rgba(0,0,0,.32);cursor:pointer;z-index:30}.fab svg{width:21px;fill:none;stroke:white;stroke-width:1.8}\n@keyframes pulse{50%{opacity:.35;transform:scale(.78)}}@keyframes float{50%{transform:translateY(-12px)}}@keyframes scroll{to{transform:translateX(-50%)}}\n@media(max-width:950px){.heroGrid{grid-template-columns:1fr}.visual{min-height:300px;margin-top:-25px}.orb{width:280px}.trustInner{grid-template-columns:1fr 1fr}.offerGrid{grid-template-columns:1fr 1fr}.truthBox{grid-template-columns:1fr}.hero{padding-top:55px}}\n@media(max-width:650px){.nav{height:68px}.navRight .live{display:none}.hero{padding-top:42px}.heroGrid{gap:5px}.visual{min-height:260px}.orb{width:225px}.floatCard{min-width:140px;padding:11px 12px}.f1{left:-5px}.f2{right:-8px}.trustInner,.offerGrid,.offerGrid.two{grid-template-columns:1fr}.trustItem{border-right:0;border-bottom:1px solid var(--line)}.section{padding-top:54px}.sectionHead{align-items:flex-start;flex-direction:column}.offer{min-height:320px}.footer{flex-direction:column}.shareBtn{display:none}}\n@media(prefers-reduced-motion:reduce){*{animation:none!important;scroll-behavior:auto!important}.offer:hover{transform:none}}\n</style>\n</head>\n<body><div class=\"noise\"></div>\n<nav class=\"nav\"><div class=\"logo\">IZAKHONO <span>REVENUE SPRINT</span></div><div class=\"navRight\"><div class=\"live\"><i class=\"dot\"></i> LIVE · REVENUE MODE</div><button class=\"shareBtn\" onclick=\"sharePage()\">Share</button></div></nav>\n<header class=\"hero\"><div class=\"heroGrid\"><div><div class=\"eyebrow\">LAUNCH · SELL · MIGRATE · STABILISE</div><h1>Built enough.<span class=\"accent\">Now we convert.</span></h1><p class=\"lead\">One commercial front door for the IZAKHONO portfolio. Direct checkout where money can move today. Real booking and reservation journeys where the customer relationship can start now.</p><div class=\"heroActions\"><a class=\"btn primary\" href=\"#live-money\">See live checkout <span>→</span></a><a class=\"btn secondary\" href=\"#journeys\">Start a customer journey</a><a class=\"btn secondary\" href=\"https://yfawrenhudjomhnglfhq.supabase.co/functions/v1/izakhono-gateway\">Explore all platforms</a></div></div>\n<div class=\"visual\" aria-hidden=\"true\"><div class=\"orb\"></div><div class=\"floatCard f1\"><b>R299</b><span>RE5 · PAY NOW</span></div><div class=\"floatCard f2\"><b>R549</b><span>RE1 + RE5</span></div><div class=\"floatCard f3\"><b>R999+</b><span>WEBSTART</span></div><div class=\"floatCard f4\"><b>LIVE</b><span>BOOKINGS + LEADS</span></div></div></div></header>\n<section class=\"trust\"><div class=\"trustInner\"><div class=\"trustItem\"><strong>Secure checkout</strong><span>iKhokha on live FAISReady offers</span></div><div class=\"trustItem\"><strong>Real lead capture</strong><span>WebStart, ALLEGRO and YenZaNow</span></div><div class=\"trustItem\"><strong>Clear launch states</strong><span>No fake payment or launch claims</span></div><div class=\"trustItem\"><strong>Privacy-safe telemetry</strong><span>No IP storage or device fingerprinting</span></div></div></section>\n<div class=\"marquee\"><div class=\"track\"><span>FAISREADY RE5 LIVE</span><span>RE1 + RE5 BUNDLE LIVE</span><span>WEBSTART OPEN</span><span>ALLEGRO RESERVATIONS OPEN</span><span>YENZANOW BOOKINGS OPEN</span><span>MATRIC DEMO LIVE</span><span>FAISREADY RE5 LIVE</span><span>RE1 + RE5 BUNDLE LIVE</span><span>WEBSTART OPEN</span><span>ALLEGRO RESERVATIONS OPEN</span><span>YENZANOW BOOKINGS OPEN</span><span>MATRIC DEMO LIVE</span></div></div>\n<section class=\"section\" id=\"live-money\"><div class=\"sectionHead\"><div><div class=\"eyebrow\">MONEY CAN MOVE TODAY</div><h2>Live checkout.</h2></div><p>These offers already connect directly to secure iKhokha checkout. No enquiry form in the middle.</p></div><div class=\"offerGrid two\"><article class=\"offer pay\">\n <div class=\"offerGlow\"></div><div class=\"offerTop\"><div class=\"icon\"><svg viewBox=\"0 0 24 24\" aria-hidden=\"true\"><path d=\"M12 3 5 6v5c0 5 3 8.5 7 10 4-1.5 7-5 7-10V6l-7-3Z\"/><path d=\"m9 12 2 2 4-5\"/></svg></div><span class=\"state\">PAY NOW</span></div>\n <div class=\"mini\">LIVE IKHOKHA CHECKOUT</div><h3>FAISReady RE5</h3><div class=\"price\">R299 <small>once-off</small></div>\n <p>90 days of RE5 preparation with direct secure checkout.</p><a class=\"offerCta\" href=\"?offer=fais-re5\"><span>Pay securely</span><b>→</b></a></article><article class=\"offer pay\">\n <div class=\"offerGlow\"></div><div class=\"offerTop\"><div class=\"icon\"><svg viewBox=\"0 0 24 24\" aria-hidden=\"true\"><path d=\"m13 2-8 12h6l-1 8 9-13h-6l0-7Z\"/></svg></div><span class=\"state\">PAY NOW</span></div>\n <div class=\"mini\">BEST VALUE · LIVE CHECKOUT</div><h3>RE1 + RE5 Bundle</h3><div class=\"price\">R549 <small>once-off</small></div>\n <p>Two complete preparation tracks with 120 days access.</p><a class=\"offerCta\" href=\"?offer=fais-bundle\"><span>Get the bundle</span><b>→</b></a></article></div></section>\n<section class=\"section\" id=\"journeys\"><div class=\"sectionHead\"><div><div class=\"eyebrow\">CUSTOMERS CAN START NOW</div><h2>Build. Reserve. Book.</h2></div><p>These journeys capture a real user, booking or commercial enquiry today while infrastructure migration continues behind the scenes.</p></div><div class=\"offerGrid\"><article class=\"offer start\">\n <div class=\"offerGlow\"></div><div class=\"offerTop\"><div class=\"icon\"><svg viewBox=\"0 0 24 24\" aria-hidden=\"true\"><rect x=\"3\" y=\"4\" width=\"18\" height=\"16\" rx=\"2\"/><path d=\"M3 8h18M7 6h.01M10 6h.01\"/></svg></div><span class=\"state\">START NOW</span></div>\n <div class=\"mini\">BUSINESS LAUNCH</div><h3>IZAKHONO WebStart</h3><div class=\"price\">From R999 <small>+ R99/month</small></div>\n <p>Build, brand and publish a professional business website.</p><a class=\"offerCta\" href=\"?offer=webstart\"><span>Start building</span><b>→</b></a></article><article class=\"offer start\">\n <div class=\"offerGlow\"></div><div class=\"offerTop\"><div class=\"icon\"><svg viewBox=\"0 0 24 24\" aria-hidden=\"true\"><path d=\"M9 18V5l10-2v13\"/><circle cx=\"6\" cy=\"18\" r=\"3\"/><circle cx=\"16\" cy=\"16\" r=\"3\"/></svg></div><span class=\"state\">RESERVE NOW</span></div>\n <div class=\"mini\">CREATOR COMMERCE</div><h3>ALLEGRO Creator Launch</h3><div class=\"price\">From R299 <small>reservation</small></div>\n <p>Creator, sponsor and founding launch packages with real lead capture.</p><a class=\"offerCta\" href=\"?offer=allegro\"><span>Reserve a package</span><b>→</b></a></article><article class=\"offer start\">\n <div class=\"offerGlow\"></div><div class=\"offerTop\"><div class=\"icon\"><svg viewBox=\"0 0 24 24\" aria-hidden=\"true\"><path d=\"m14 7 3-3 3 3-3 3M13 8l-9 9 3 3 9-9\"/><path d=\"m11 4 9 9\"/></svg></div><span class=\"state\">BOOK NOW</span></div>\n <div class=\"mini\">LOCAL SERVICES</div><h3>YenZaNow</h3><div class=\"price\">Book a Pro <small>Johannesburg-first</small></div>\n <p>Send a real service request for plumbing, electrical, repairs and more.</p><a class=\"offerCta\" href=\"?offer=yenzanow\"><span>Book a pro</span><b>→</b></a></article></div></section>\n<section class=\"section\"><div class=\"sectionHead\"><div><div class=\"eyebrow\">PIPELINE WITHOUT PRETENCE</div><h2>Pre-launch.</h2></div><p>We still generate interest where the product experience is public, but we do not present payments as active until the gate is genuinely ready.</p></div><div class=\"offerGrid two\"><article class=\"offer pre\">\n <div class=\"offerGlow\"></div><div class=\"offerTop\"><div class=\"icon\"><svg viewBox=\"0 0 24 24\" aria-hidden=\"true\"><path d=\"m2 9 10-5 10 5-10 5L2 9Z\"/><path d=\"M6 11v5c3 2 9 2 12 0v-5\"/></svg></div><span class=\"state\">PRE-LAUNCH</span></div>\n <div class=\"mini\">LEARNER PIPELINE</div><h3>Matric Rewrite Academy</h3><div class=\"price\">From R250 <small>entry offer</small></div>\n <p>Start with the public Matric Rewrite pathway. Payment status is only shown where the destination confirms it.</p><a class=\"offerCta\" href=\"?offer=matric\"><span>Explore the offer</span><b>→</b></a></article></div></section>\n<section class=\"section\"><div class=\"sectionHead\"><div><div class=\"eyebrow\">SUPERCOOL · LOWEST-HANGING FRUIT</div><h2>Move now.</h2></div><p>Fast-entry offers selected for owned distribution. Every click routes through IZAKHONO Revenue telemetry before hand-off.</p></div><div class=\"offerGrid\"><article class=\"offer\"><div class=\"mini\">R99 VEHICLE SECOND OPINION</div><h3>AUTO AI</h3><div class=\"price\">R99 <small>entry offer</small></div><p>Get a second opinion on a vehicle repair quotation before you commit.</p><a class=\"offerCta\" href=\"?offer=auto-ai\"><span>Check my repair quote</span><b>→</b></a></article><article class=\"offer\"><div class=\"mini\">SME GROWTH ENTRY POINT</div><h3>IZAKHONO ONE Health Check</h3><div class=\"price\">Free <small>3-minute check</small></div><p>Find business gaps first, then move into implementation support where needed.</p><a class=\"offerCta\" href=\"?offer=one-health\"><span>Take the Health Check</span><b>→</b></a></article><article class=\"offer\"><div class=\"mini\">BEAUTY COMMERCE</div><h3>CROWNÉ Hair</h3><div class=\"price\">Reserve <small>your look</small></div><p>Explore premium hair products and use the available reservation route.</p><a class=\"offerCta\" href=\"?offer=crowne\"><span>Explore CROWNÉ</span><b>→</b></a></article></div></section>\n<section class=\"truth\"><div class=\"truthBox\"><div class=\"big\">Revenue first.<br>Infrastructure follows.</div><p>Customers can use the available gateway now while NODE01 and the sovereign IZAKHONO cutovers continue in parallel. Public entry points stay stable; the upstream infrastructure can change behind them without forcing customers to learn new links.</p></div></section>\n<footer class=\"footer\"><div><strong style=\"color:white\">IZAKHONO AFRICA (PTY) LTD</strong><br>Revenue Sprint · controlled production</div><div>Gateway-first · feature freeze active · privacy-safe click telemetry</div></footer>\n<button class=\"fab\" onclick=\"sharePage()\" aria-label=\"Share Revenue Sprint\"><svg viewBox=\"0 0 24 24\"><circle cx=\"18\" cy=\"5\" r=\"3\"/><circle cx=\"6\" cy=\"12\" r=\"3\"/><circle cx=\"18\" cy=\"19\" r=\"3\"/><path d=\"m8.7 10.7 6.6-4M8.7 13.3l6.6 4\"/></svg></button>\n<script>async function sharePage(){const data={title:\"IZAKHONO Revenue Sprint\",text:\"Live checkout, bookings and launch opportunities from IZAKHONO.\",url:location.origin+location.pathname};try{if(navigator.share)await navigator.share(data);else{await navigator.clipboard.writeText(data.url);document.querySelector(\".shareBtn\")&&(document.querySelector(\".shareBtn\").textContent=\"Copied\")}}catch{}}</script>\n</body></html>";
async function record(id,reqUrl){
  const offer=offers[id]; if(!offer)return;
  const u=new URL(reqUrl);
  try{
    await fetch(SUPABASE_URL+"/rest/v1/izakhono_gateway_events",{
      method:"POST",
      headers:{apikey:SERVICE,authorization:"Bearer "+SERVICE,"content-type":"application/json",prefer:"return=minimal"},
      body:JSON.stringify({
        event_type:"revenue_cta",platform_slug:offer.platform,referrer_host:null,
        utm_source:(u.searchParams.get("utm_source")||"revenue-sprint").slice(0,120),
        utm_medium:(u.searchParams.get("utm_medium")||"owned").slice(0,120),
        utm_campaign:(u.searchParams.get("utm_campaign")||"launch-week").slice(0,160)
      })
    });
  }catch{}
}

const FAISREADY_ALLOWED_ORIGINS = new Set([
  "https://faisready.co.za",
  "https://www.faisready.co.za",
  "https://faisready-revenue.vercel.app",
  "https://bevanshelton-netizen.github.io",
]);
function jsonResponse(data: unknown, status = 200, headers: HeadersInit = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...headers },
  });
}
function leadCors(origin: string) {
  return {
    "access-control-allow-origin": origin,
    "access-control-allow-methods": "GET, POST, OPTIONS",
    "access-control-allow-headers": "apikey, authorization, content-type, x-client-info",
    "access-control-max-age": "86400",
    "vary": "Origin",
  };
}
function cleanLeadText(value: unknown, max: number) {
  if (typeof value !== "string") return "";
  return value.replace(/[\u0000-\u001f\u007f]/g, "").replace(/\s+/g, " ").trim().slice(0, max);
}
function validLeadEmail(value: string) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(value) && value.length <= 254;
}
function validLeadPhone(value: string) {
  return /^\+?\d{7,15}$/.test(value);
}
async function leadIpHash(ip: string) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(SERVICE), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const signature = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(ip));
  return Array.from(new Uint8Array(signature)).map((b) => b.toString(16).padStart(2, "0")).join("");
}
function serviceHeaders() {
  return { apikey: SERVICE, authorization: "Bearer " + SERVICE, "content-type": "application/json" };
}
async function saveFaisreadyLead(body: Record<string, unknown>, req: Request) {
  const fullName = cleanLeadText(body.full_name, 120);
  const email = cleanLeadText(body.email, 254).toLowerCase();
  const phone = cleanLeadText(body.phone, 40).replace(/[^\d+]/g, "");
  const product = cleanLeadText(body.product_interest, 20);
  const preferredChannel = cleanLeadText(body.preferred_channel, 20) || "whatsapp";
  const sector = cleanLeadText(body.sector, 40) || "financial_services";
  const pathwayMap: Record<string, string> = {
    RE1: "RE1",
    RE5: "RE5",
    RE1_RE5: "RE1 + RE5",
    COMPANY: "GENERAL",
  };
  const examPathway = pathwayMap[product];
  if (fullName.length < 2) return { status: 400, body: { ok: false, error: "Please enter your full name." } };
  if (!validLeadEmail(email)) return { status: 400, body: { ok: false, error: "Please enter a valid email address." } };
  if (!validLeadPhone(phone)) return { status: 400, body: { ok: false, error: "Please enter a valid phone number, including country code." } };
  if (!examPathway) return { status: 400, body: { ok: false, error: "Please select a valid FAISReady package." } };
  if (!["email", "whatsapp", "phone"].includes(preferredChannel)) return { status: 400, body: { ok: false, error: "Please select a valid contact method." } };
  if (!["financial_services", "property", "accounting", "healthcare", "other"].includes(sector)) return { status: 400, body: { ok: false, error: "Please select a valid sector." } };
  if (body.consent !== true) return { status: 400, body: { ok: false, error: "Consent is required to process this request." } };

  let ipHash: string | null = null;
  const ip = req.headers.get("cf-connecting-ip") ?? req.headers.get("x-real-ip") ?? req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "";
  if (ip && ip.length <= 128) {
    ipHash = await leadIpHash(ip);
    const query = new URLSearchParams({
      select: "id",
      ip_hash: "eq." + ipHash,
      created_at: "gte." + new Date(Date.now() - 10 * 60 * 1000).toISOString(),
      limit: "5",
    });
    const recentResponse = await fetch(SUPABASE_URL + "/rest/v1/faisready_professional_exam_leads?" + query.toString(), { headers: serviceHeaders() });
    if (!recentResponse.ok) return { status: 503, body: { ok: false, error: "Lead intake is temporarily unavailable." } };
    const recent = await recentResponse.json();
    if (Array.isArray(recent) && recent.length >= 5) {
      return { status: 429, body: { ok: false, error: "Too many requests. Please try again later." } };
    }
  }

  const candidateRef = cleanLeadText(body.request_id, 36);
  const sourceRef = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(candidateRef)
    ? candidateRef
    : crypto.randomUUID();
  const payload = {
    full_name: fullName,
    email,
    mobile: phone,
    sector,
    exam_pathway: examPathway,
    preferred_channel: preferredChannel,
    source: "faisready-site",
    campaign: cleanLeadText(body.utm_campaign, 120) || "re1-payment-link-request",
    consent_to_contact: true,
    consent_notice_version: "2026-12-05",
    source_ref: sourceRef,
    ip_hash: ipHash,
  };
  const inserted = await fetch(SUPABASE_URL + "/rest/v1/faisready_professional_exam_leads", {
    method: "POST",
    headers: { ...serviceHeaders(), prefer: "return=representation" },
    body: JSON.stringify(payload),
  });
  if (!inserted.ok) {
    console.error("FAISReady professional lead insert failed:", inserted.status);
    return { status: 503, body: { ok: false, error: "We could not save your request. Please try again." } };
  }
  const rows = await inserted.json();
  return { status: 201, body: { ok: true, received: true, reference: Array.isArray(rows) ? rows[0]?.id ?? null : null } };
}

Deno.serve(async(req)=>{
  const u=new URL(req.url);
  const origin=req.headers.get("origin")||"";
  const originAllowed=FAISREADY_ALLOWED_ORIGINS.has(origin);
  const cors=originAllowed?leadCors(origin):{};

  if(req.method==="OPTIONS"){
    return new Response(null,{status:originAllowed?204:403,headers:cors});
  }
  if(req.method==="POST"){
    if(!originAllowed) return jsonResponse({ok:false,error:"Origin not allowed."},403);
    if(!req.headers.get("apikey")) return jsonResponse({ok:false,error:"Missing project API key."},401,cors);
    const length=Number(req.headers.get("content-length")||"0");
    if(length>8192) return jsonResponse({ok:false,error:"Request is too large."},413,cors);
    let body:Record<string,unknown>;
    try{
      body=await req.json();
      if(!body||typeof body!=="object"||Array.isArray(body)) throw new Error("invalid");
    }catch{
      return jsonResponse({ok:false,error:"A valid JSON request is required."},400,cors);
    }
    if(cleanLeadText(body.website,200)) return jsonResponse({ok:true,received:true},200,cors);
    try{
      const result=await saveFaisreadyLead(body,req);
      return jsonResponse(result.body,result.status,cors);
    }catch(error){
      console.error("FAISReady lead intake error:",error instanceof Error?error.message:"unknown");
      return jsonResponse({ok:false,error:"Lead intake is temporarily unavailable."},503,cors);
    }
  }
  if(u.searchParams.get("health")==="1") return Response.json({ok:true,service:"IZAKHONO Revenue Sprint",version:4,offers:Object.keys(offers),direct_checkout:["fais-re5","fais-bundle"],faisready_lead_intake:true});
  const offerId=(u.searchParams.get("offer")||"").trim();
  if(offerId){
    const offer=offers[offerId]; if(!offer)return new Response("Unknown offer",{status:404});
    await record(offerId,req.url);
    return Response.redirect(offer.target,302);
  }
  return new Response(req.method==="HEAD"?null:html,{status:200,headers:{"content-type":"text/html; charset=utf-8","cache-control":"public, max-age=60, s-maxage=180","x-content-type-options":"nosniff","referrer-policy":"strict-origin-when-cross-origin","x-frame-options":"DENY"}});
});