import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const sql = await readFile(new URL('./database-proposals/postgrest-one-schema-exposure.sql', import.meta.url), 'utf8');
const normalized = sql.replace(/\s+/g, ' ').toLowerCase();
assert.match(normalized, /proposal only/);
assert.match(normalized, /pgrst\.db_schemas currently/);
assert.match(normalized, /set to public,graphql_public,storage,identity/);
assert.match(normalized, /has_schema_privilege\('anon', 'one', 'usage'\)/);
assert.match(normalized, /has_schema_privilege\('authenticated', 'one', 'usage'\)/);
assert.match(normalized, /c\.relrowsecurity is not true/);
assert.match(normalized, /has_table_privilege\('anon', c\.oid, 'select'\)/);
assert.match(normalized, /has_table_privilege\('authenticated', c\.oid, 'delete'\)/);
assert.match(normalized, /has_schema_privilege\('service_role', 'one', 'usage'\)/);
assert.match(normalized, /alter role authenticator set pgrst\.db_schemas = 'public,graphql_public,storage,identity,one'/);
assert.match(normalized, /notify pgrst, 'reload config'/);
assert.doesNotMatch(normalized, /grant (select|insert|update|delete|usage)/);
console.log('NODE01 PostgREST schema exposure proposal boundary tests: PASS');
