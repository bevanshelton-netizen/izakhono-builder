import { access, readFile } from 'node:fs/promises';

const required=[
  'src/index.js',
  'src/core.js',
  'src/reconciliation.js',
  'public/index.html',
  'public/mock-checkout.html',
  'migrations/0001_core.sql',
  'migrations/0007_reconciliation.sql',
  'migrations/0017_izakhono_pay_api_key_issuance.sql',
  'migrations/0018_izakhono_pay_live_readiness.sql',
  'migrations/0019_business_of_music_merchant_staged.sql',
  'migrations/0021_merchant_api_key_schema.sql',
  'migrations/0022_retire_legacy_provider_routes.sql',
  'scripts/verify-sqlite-migrations.py',
  'ZERO-TOUCH-RECONCILIATION.md',
  'wrangler.jsonc',
];
for(const file of required) await access(new URL(`../${file}`,import.meta.url));

const config=await readFile(new URL('../wrangler.jsonc',import.meta.url),'utf8');
if(!config.includes('00000000-0000-0000-0000-000000000000')) throw new Error('Expected fail-closed D1 placeholder before infrastructure provisioning');

const reconciliation=await readFile(new URL('../src/reconciliation.js',import.meta.url),'utf8');
for(const contract of [
  'deterministicReferenceMatching: true',
  'exactAmountAndCurrencyRequired: true',
  'automaticFuzzyMatching: false',
  'amountOnlyMatching: false',
  'autoSettlement: false',
  'fundCustody: false',
]) {
  if(!reconciliation.includes(contract)) throw new Error(`Reconciliation safety contract missing: ${contract}`);
}

console.log('IZAKHONO PAY layout and zero-touch reconciliation safety contract verified');
