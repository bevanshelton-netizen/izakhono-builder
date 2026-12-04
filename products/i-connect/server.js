const express = require('express');
const path = require('path');
const networkRoute = require('./api/network-route');
const { getReadiness } = require('./api/readiness');

const app = express();
app.disable('x-powered-by');
app.use(express.json({ limit: '1mb' }));

// Baseline browser/API hardening. Apply before any public asset or API route.
app.use((req, res, next) => {
  res.set('X-Content-Type-Options', 'nosniff');
  res.set('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.set('X-Frame-Options', 'DENY');
  next();
});

const root = __dirname;

// Serve only the explicitly public web assets. Never expose the API handlers,
// deployment files, environment examples, or internal operational documents.
app.get('/', (req, res) => res.sendFile(path.join(root, 'index.html')));
for (const asset of ['styles.css', 'app.js', 'health.js', 'auth.js', 'customer-control.js', 'checkout.js']) {
  app.get(`/${asset}`, (req, res) => res.sendFile(path.join(root, asset)));
}
app.use('/agent', express.static(path.join(root, 'agent'), {
  dotfiles: 'deny',
  index: 'index.html',
  fallthrough: false
}));

// Liveness: proves only that this process can answer HTTP requests.
// Keep this independent of supplier, database and payment activation.
app.get('/api/health', (req, res) => {
  res.set('Cache-Control', 'no-store');
  res.status(200).json({
    service: 'I-CONNECT',
    status: 'alive',
    process: 'ready',
    productionReady: false
  });
});

// Readiness: reports integration configuration without exposing secret values.
// Configuration alone is not proof of supplier approval or live commercial readiness.
app.get('/api/readiness', (req, res) => {
  res.set('Cache-Control', 'no-store');
  const readiness = getReadiness();
  res.status(readiness.productionReady ? 200 : 503).json(readiness.body);
});

app.get('/api/runtime', (req, res) => res.json({
  service: 'I-CONNECT',
  runtime: 'IZAKHONO portable container',
  platformDependency: 'none',
  node: process.version
}));

app.all('/api/network/route', networkRoute);

// Shared authenticated customer and lifecycle APIs. Mount explicitly for the
// owned Express runtime and the single-function Vercel fallback.
require('./runtime/register-api-routes')(app);

if (require.main === module) {
  const port = Number(process.env.PORT || 3000);
  app.listen(port, () => console.log(`I-CONNECT listening on ${port}`));
}

module.exports = app;
