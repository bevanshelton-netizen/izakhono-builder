import { readFile } from 'node:fs/promises';

const registry = JSON.parse(await readFile(new URL('./project-registry.json', import.meta.url), 'utf8'));
const allowed = new Set(['discovered','source_found','reconciliation_required','staging','verified','owned_live','hold']);
if (registry.schema_version !== '1.0.0') throw new Error('Unexpected registry schema version');
if (!Array.isArray(registry.projects) || registry.projects.length < 1) throw new Error('Project registry is empty');
if (registry.promotion_policy?.unknown_or_missing_evidence_fails_closed !== true) throw new Error('Fail-closed promotion policy missing');
if (registry.promotion_policy?.require_owner_approval_for_cutover !== true) throw new Error('Owner cutover approval gate missing');
const ids = new Set();
for (const project of registry.projects) {
  if (!project.id || ids.has(project.id)) throw new Error('Project ID missing or duplicated: ' + project.id);
  ids.add(project.id);
  if (!allowed.has(project.state)) throw new Error(project.id + ': invalid lifecycle state');
  if (project.engine !== 'independent') throw new Error(project.id + ': independent engine boundary missing');
  if (!project.source?.repository || !project.source?.path) throw new Error(project.id + ': canonical source reference missing');
  if (project.state === 'owned_live' && !project.cutover_evidence) throw new Error(project.id + ': owned_live requires explicit cutover evidence');
}
const allegro = registry.projects.find(project => project.id === 'allegro-vibez');
if (!allegro || allegro.kind !== 'musicians-website' || !allegro.notes?.includes('Not a manual or book') || !allegro.notes?.includes('THE BUSINESS OF MUSIC is a separate publication')) throw new Error('ALLEGRO VIBEZ identity boundary failed');
const nextrade = registry.projects.find(project => project.id === 'nextradefinx');
if (!nextrade || nextrade.state !== 'hold') throw new Error('NexTradeFinX security hold must remain active');
const eduBuild = registry.projects.find(project => project.id === 'edu-build-ecd360');
if (!eduBuild || eduBuild.division !== 'Edu-Build Institute Shelton Campuses') throw new Error('Edu-Build legal boundary missing');
console.log('IZAKHONO ONE project registry test: PASS (' + registry.projects.length + ' projects)');
