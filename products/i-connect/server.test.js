const test = require('node:test');
const assert = require('node:assert/strict');
const app = require('./server');

test('I-CONNECT Express app exposes only approved public assets and fail-closed health', async () => {
  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve, reject) => {
    server.once('listening', resolve);
    server.once('error', reject);
  });
  const address = server.address();
  const base = `http://127.0.0.1:${address.port}`;

  try {
    const home = await fetch(base + '/');
    assert.equal(home.status, 200);
    assert.match(await home.text(), /I-CONNECT/);
    assert.equal(home.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(home.headers.get('x-frame-options'), 'DENY');

    const css = await fetch(base + '/styles.css');
    assert.equal(css.status, 200);

    const agent = await fetch(base + '/agent/');
    assert.equal(agent.status, 200);

    const health = await fetch(base + '/api/health');
    assert.equal(health.status, 200);
    const healthBody = await health.json();
    assert.equal(healthBody.service, 'I-CONNECT');
    assert.equal(healthBody.productionReady, false);

    for (const path of ['/api/checkout-intent.js', '/api/provider-attempt.js', '/README.md', '/.env.example']) {
      const response = await fetch(base + path);
      assert.equal(response.status, 404, `${path} must not be publicly served`);
      const body = await response.text();
      assert.doesNotMatch(body, /ic_prepare_checkout_intent_for_customer|SUPABASE_SERVICE_ROLE_KEY/);
    }
  } finally {
    await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  }
});
