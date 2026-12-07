import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const sql = await readFile(new URL('./database-proposals/owner-session-validation.sql', import.meta.url), 'utf8');
const normalized = sql.replace(/\\s+/g, ' ').toLowerCase();
assert.match(normalized, /create or replace function one\\.validate_owner_session\\s*\\(\\s*p_session_id uuid\\s*,\\s*p_user_id uuid\\s*\\)/);
assert.match(normalized, /returns boolean/);
assert.match(normalized, /security definer/);
assert.match(normalized, /set search_path = ''/);
assert.match(normalized, /from auth\\.sessions as s/);
assert.match(normalized, /where s\\.id = p_session_id and s\\.user_id = p_user_id/);
assert.match(normalized, /revoke all on function one\\.validate_owner_session\\(uuid, uuid\\) from public, anon, authenticated/);
assert.match(normalized, /grant execute on function one\\.validate_owner_session\\(uuid, uuid\\) to service_role/);
assert.doesNotMatch(normalized, /grant select .*auth\\.sessions/);
assert.match(normalized, /proposal only/);
console.log('NODE01 owner session validation SQL proposal boundary tests: PASS');
