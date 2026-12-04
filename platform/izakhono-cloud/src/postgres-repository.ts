export interface PgResult<Row> { rows: Row[]; rowCount: number; }
export interface PgClient { query<Row = Record<string, unknown>>(sql: string, values?: unknown[]): Promise<PgResult<Row>>; release(): void; }
export interface PgPool { connect(): Promise<PgClient>; }
export type CloudPermission = 'projects.read'|'projects.create'|'compute.instances.read'|'compute.instances.create'|'compute.instances.delete'|'usage.read'|'tokens.manage'|'tokens.manage';
export interface PgPrincipal { tokenId: string; subject: string; organizationId: string; permissions: CloudPermission[]; projectIds: string[]; }
export interface PgProject { id: string; organization_id: string; name: string; region: string; }
export interface PgInstance { id: string; organization_id: string; project_id: string; name: string; profile_id: string; vcpu: number; memory_mb: number; disk_gb: number; image: string; state: string; adapter: string; }
export interface PgOperation { id: string; organization_id: string; project_id: string; kind: string; status: string; resource_id: string; }
export class RepositoryError extends Error { constructor(public code: string, message: string, public status: number) { super(message); this.name='RepositoryError'; } }
const PROFILES = { small:{vcpu:1,memory_mb:1024,disk_gb:20}, standard:{vcpu:2,memory_mb:4096,disk_gb:60}, compute:{vcpu:4,memory_mb:8192,disk_gb:100} } as const;
const makeId=(prefix:string)=>`${prefix}_${crypto.randomUUID().replaceAll('-','')}`;
const newRawToken=()=>{const bytes=crypto.getRandomValues(new Uint8Array(48));const binary=Array.from(bytes,x=>String.fromCharCode(x)).join('');return 'izk_live_'+btoa(binary).replace(/=/g,'').replace(/\\+/g,'-').replace(/\\//g,'_');};
const sha256=async(value:string)=>{const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value));return [...new Uint8Array(bytes)].map(x=>x.toString(16).padStart(2,'0')).join('');};
const requirePermission=(principal:PgPrincipal, permission:CloudPermission)=>{if(!principal.permissions.includes(permission))throw new RepositoryError('permission_denied','Caller lacks required permission',403);};
const audit=async(client:PgClient,principal:PgPrincipal,action:string,outcome:'allowed'|'denied',detail:Record<string,unknown>={},projectId:string|null=null)=>{await client.query('INSERT INTO cloud_audit_events(id,organization_id,project_id,actor,action,outcome,detail) VALUES($1,$2,$3,$4,$5,$6,$7::jsonb)',[makeId('audit'),principal.organizationId,projectId,principal.subject,action,outcome,JSON.stringify(detail)]);};

/** PostgreSQL persistence adapter for the IZAKHONO-owned HOST runtime. No provider SDK or vendor API is used here. */

export interface PgClaimedOperation extends PgOperation { attempts:number; lease_owner:string; }
export interface PgClaimedWork { operation:PgClaimedOperation; instance:PgInstance; }

/** Durable queue operations. Claims are exclusive across concurrent workers and leases expire after worker loss. */
export class PostgresCloudRepository {
  constructor(private readonly pool:PgPool) {}
  async authenticate(rawToken:string):Promise<PgPrincipal|null>{
    if(!/^izk_live_[A-Za-z0-9_-]{32,}$/.test(rawToken))return null;
    const tokenHash=await sha256(rawToken); const client=await this.pool.connect();
    try{const result=await client.query<any>('SELECT id,organization_id,subject,permissions,project_ids,expires_at,revoked_at FROM cloud_api_tokens WHERE token_hash=$1',[tokenHash]);const row=result.rows[0];if(!row||row.revoked_at||(row.expires_at&&new Date(row.expires_at).getTime()<=Date.now()))return null;await client.query('UPDATE cloud_api_tokens SET last_used_at=now() WHERE id=$1',[row.id]);const permissions=Array.isArray(row.permissions)?row.permissions:JSON.parse(row.permissions||'[]');const projectIds=Array.isArray(row.project_ids)?row.project_ids:JSON.parse(row.project_ids||'[]');return{tokenId:row.id,organizationId:row.organization_id,subject:row.subject,permissions,projectIds};}finally{client.release();}
  }
  async createProject(principal:PgPrincipal,input:{name:string;region?:string},idempotencyKey:string):Promise<PgProject>{
    requirePermission(principal,'projects.create');const name=input.name.trim();if(name.length<2||name.length>80)throw new RepositoryError('invalid_name','Project name must contain 2 to 80 characters',400);if(idempotencyKey.length<16||idempotencyKey.length>128)throw new RepositoryError('invalid_idempotency_key','A valid idempotency key is required',400);
    const client=await this.pool.connect();try{await client.query('BEGIN');await client.query('SELECT id FROM cloud_api_tokens WHERE id=$1 AND organization_id=$2 FOR UPDATE',[principal.tokenId,principal.organizationId]);const old=await client.query<{resource_id:string}>('SELECT resource_id FROM cloud_idempotency WHERE organization_id=$1 AND scope=$2 AND idem_key=$3',[principal.organizationId,'project',idempotencyKey]);if(old.rows[0]){const found=await client.query<PgProject>('SELECT id,organization_id,name,region FROM cloud_projects WHERE id=$1',[old.rows[0].resource_id]);if(found.rows[0]){await client.query('COMMIT');return found.rows[0];}}const projectId=makeId('prj');const region=(input.region||'default').trim().slice(0,80);const inserted=await client.query<PgProject>('INSERT INTO cloud_projects(id,organization_id,name,region) VALUES($1,$2,$3,$4) RETURNING id,organization_id,name,region',[projectId,principal.organizationId,name,region]);await client.query('INSERT INTO cloud_idempotency(organization_id,scope,idem_key,resource_id) VALUES($1,$2,$3,$4)',[principal.organizationId,'project',idempotencyKey,projectId]);await client.query("UPDATE cloud_api_tokens SET project_ids=project_ids || jsonb_build_array($1::text) WHERE id=$2",[projectId,principal.tokenId]);await audit(client,principal,'projects.create','allowed',{projectId},projectId);await client.query('COMMIT');return inserted.rows[0];}catch(error){await client.query('ROLLBACK');throw error;}finally{client.release();}
  }
  async listProjects(principal:PgPrincipal):Promise<PgProject[]>{requirePermission(principal,'projects.read');if(!principal.projectIds.length)return[];const client=await this.pool.connect();try{const result=await client.query<PgProject>('SELECT id,organization_id,name,region FROM cloud_projects WHERE organization_id=$1 AND id=ANY($2::text[]) ORDER BY created_at DESC',[principal.organizationId,principal.projectIds]);return result.rows;}finally{client.release();}}
  async createInstance(principal:PgPrincipal,input:{projectId:string;name:string;profileId:string;image:string},idempotencyKey:string):Promise<{instance:PgInstance;operation:PgOperation}>{
    requirePermission(principal,'compute.instances.create');if(!principal.projectIds.includes(input.projectId))throw new RepositoryError('project_not_found','Project not found in caller scope',404);if(!/^[a-zA-Z0-9][a-zA-Z0-9-]{0,62}$/.test(input.name))throw new RepositoryError('invalid_instance_name','Invalid instance name',400);if(!/^[-a-zA-Z0-9._]+@sha256:[a-f0-9]{64}$/.test(input.image))throw new RepositoryError('invalid_image','An immutable image@sha256 reference is required',400);if(idempotencyKey.length<16||idempotencyKey.length>128)throw new RepositoryError('invalid_idempotency_key','A valid idempotency key is required',400);const profile=PROFILES[input.profileId as keyof typeof PROFILES];if(!profile)throw new RepositoryError('profile_not_found','Profile not in approved catalogue',400);
    const client=await this.pool.connect();try{await client.query('BEGIN');const project=await client.query('SELECT id FROM cloud_projects WHERE id=$1 AND organization_id=$2 FOR UPDATE',[input.projectId,principal.organizationId]);if(!project.rows[0])throw new RepositoryError('project_not_found','Project not found in caller scope',404);const old=await client.query<{resource_id:string}>('SELECT resource_id FROM cloud_idempotency WHERE organization_id=$1 AND scope=$2 AND idem_key=$3',[principal.organizationId,`instance:${input.projectId}`,idempotencyKey]);if(old.rows[0]){const existing=await client.query<PgInstance>('SELECT * FROM cloud_instances WHERE id=$1',[old.rows[0].resource_id]);const operation=await client.query<PgOperation>('SELECT * FROM cloud_operations WHERE resource_id=$1 AND kind=$2 ORDER BY created_at DESC LIMIT 1',[old.rows[0].resource_id,'compute.instance.create']);if(existing.rows[0]&&operation.rows[0]){await client.query('COMMIT');return{instance:existing.rows[0],operation:operation.rows[0]};}}const quota=await client.query<any>('SELECT max_instances,max_vcpu,max_memory_mb FROM cloud_quotas WHERE organization_id=$1 FOR UPDATE',[principal.organizationId]);const q=quota.rows[0];if(!q)throw new RepositoryError('quota_missing','Organisation quota is not configured',409);const usage=await client.query<any>("SELECT COUNT(*)::int AS n,COALESCE(SUM(vcpu),0)::int AS cpu,COALESCE(SUM(memory_mb),0)::bigint AS mem FROM cloud_instances WHERE organization_id=$1 AND state NOT IN ('deleted','failed')",[principal.organizationId]);const u=usage.rows[0];if(Number(u.n)+1>q.max_instances||Number(u.cpu)+profile.vcpu>q.max_vcpu||Number(u.mem)+profile.memory_mb>q.max_memory_mb){await audit(client,principal,'compute.instances.create','denied',{reason:'quota_exceeded',profileId:input.profileId},input.projectId);await client.query('COMMIT');throw new RepositoryError('quota_exceeded','Organisation quota exceeded',409);}const instanceId=makeId('vm');const opId=makeId('op');const instance=(await client.query<PgInstance>("INSERT INTO cloud_instances(id,organization_id,project_id,name,profile_id,vcpu,memory_mb,disk_gb,image,state,adapter) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,'requested','pending') RETURNING *",[instanceId,principal.organizationId,input.projectId,input.name,input.profileId,profile.vcpu,profile.memory_mb,profile.disk_gb,input.image])).rows[0];const operation=(await client.query<PgOperation>("INSERT INTO cloud_operations(id,organization_id,project_id,kind,status,resource_id) VALUES($1,$2,$3,'compute.instance.create','queued',$4) RETURNING *",[opId,principal.organizationId,input.projectId,instanceId])).rows[0];await client.query('INSERT INTO cloud_idempotency(organization_id,scope,idem_key,resource_id) VALUES($1,$2,$3,$4)',[principal.organizationId,`instance:${input.projectId}`,idempotencyKey,instanceId]);await audit(client,principal,'compute.instances.create','allowed',{instanceId,profileId:input.profileId,adapter:'pending'},input.projectId);await client.query('COMMIT');return{instance,operation};}catch(error){await client.query('ROLLBACK');throw error;}finally{client.release();}
  }
  async getOperation(principal:PgPrincipal,operationId:string):Promise<PgOperation>{requirePermission(principal,'compute.instances.read');const client=await this.pool.connect();try{const result=await client.query<PgOperation>('SELECT * FROM cloud_operations WHERE id=$1 AND organization_id=$2 AND project_id=ANY($3::text[])',[operationId,principal.organizationId,principal.projectIds]);if(!result.rows[0])throw new RepositoryError('operation_not_found','Operation not found in caller scope',404);return result.rows[0];}finally{client.release();}}
  async requestDeleteInstance(principal:PgPrincipal,instanceId:string,confirmation:string):Promise<PgOperation>{
    requirePermission(principal,'compute.instances.delete');
    if(!confirmation||confirmation.length<20)throw new RepositoryError('confirmation_required','A valid explicit destruction confirmation is required',403);
    const client=await this.pool.connect();
    try{
      await client.query('BEGIN');
      const found=await client.query<PgInstance>("SELECT * FROM cloud_instances WHERE id=$1 AND organization_id=$2 AND project_id=ANY($3::text[]) FOR UPDATE",[instanceId,principal.organizationId,principal.projectIds]);
      const instance=found.rows[0];if(!instance)throw new RepositoryError('instance_not_found','Instance not found in caller scope',404);
      if(instance.state==='deleted'){const old=await client.query<PgOperation>("SELECT * FROM cloud_operations WHERE resource_id=$1 AND kind='compute.instance.delete' ORDER BY created_at DESC LIMIT 1",[instanceId]);if(old.rows[0]){await client.query('COMMIT');return old.rows[0];}}
      if(instance.state==='deleting'){const old=await client.query<PgOperation>("SELECT * FROM cloud_operations WHERE resource_id=$1 AND kind='compute.instance.delete' AND status IN ('queued','running') ORDER BY created_at DESC LIMIT 1",[instanceId]);if(old.rows[0]){await client.query('COMMIT');return old.rows[0];}}
      if(instance.state==='failed')throw new RepositoryError('instance_state_conflict','Failed instances require operator review before deletion',409);
      await client.query("UPDATE cloud_instances SET state='deleting' WHERE id=$1",[instanceId]);
      const op=(await client.query<PgOperation>("INSERT INTO cloud_operations(id,organization_id,project_id,kind,status,resource_id) VALUES($1,$2,$3,'compute.instance.delete','queued',$4) RETURNING *",[makeId('op'),principal.organizationId,instance.project_id,instanceId])).rows[0];
      await audit(client,principal,'compute.instances.delete','allowed',{instanceId,queued:true},instance.project_id);
      await client.query('COMMIT');return op;
    }catch(error){await client.query('ROLLBACK');throw error;}finally{client.release();}
  }
  async claimNextOperation(workerId:string,leaseSeconds=60):Promise<PgClaimedWork|null>{
    if(!/^[a-zA-Z0-9._:-]{3,100}$/.test(workerId))throw new RepositoryError('invalid_worker_id','Invalid worker identity',400);
    if(!Number.isInteger(leaseSeconds)||leaseSeconds<10||leaseSeconds>600)throw new RepositoryError('invalid_lease','Lease must be 10 to 600 seconds',400);
    const client=await this.pool.connect();
    try{
      await client.query('BEGIN');
      await client.query(`UPDATE cloud_operations SET status='failed',completed_at=now(),last_error=COALESCE(last_error,'{"code":"attempt_limit","message":"Operation exhausted its retry limit"}'::jsonb),lease_owner=NULL,lease_expires_at=NULL WHERE status='running' AND lease_expires_at < now() AND attempts >= 8`);
      await client.query(`UPDATE cloud_instances i SET state='failed' FROM cloud_operations o WHERE o.resource_id=i.id AND o.status='failed' AND o.last_error->>'code'='attempt_limit' AND i.state IN ('requested','provisioning','deleting')`);
      const claimed=await client.query<PgClaimedOperation>(`WITH candidate AS (
        SELECT id FROM cloud_operations
        WHERE (status='queued' OR (status='running' AND lease_expires_at < now()))
          AND attempts < 8
        ORDER BY created_at ASC
        FOR UPDATE SKIP LOCKED LIMIT 1
      )
      UPDATE cloud_operations op SET status='running',attempts=op.attempts+1,lease_owner=$1,
        lease_expires_at=now()+($2::int * interval '1 second'),last_error=NULL
      FROM candidate WHERE op.id=candidate.id
      RETURNING op.*`,[workerId,leaseSeconds]);
      if(!claimed.rows[0]){await client.query('COMMIT');return null;}
      const operation=claimed.rows[0];
      const found=await client.query<PgInstance>('SELECT * FROM cloud_instances WHERE id=$1 AND organization_id=$2 FOR UPDATE',[operation.resource_id,operation.organization_id]);
      if(!found.rows[0]){await client.query("UPDATE cloud_operations SET status='failed',last_error=$2::jsonb,completed_at=now(),lease_owner=NULL,lease_expires_at=NULL WHERE id=$1",[operation.id,JSON.stringify({code:'resource_missing',message:'Queued operation resource no longer exists'})]);await client.query('COMMIT');return null;}
      if(operation.kind==='compute.instance.create'){await client.query("UPDATE cloud_instances SET state='provisioning' WHERE id=$1",[operation.resource_id]);found.rows[0].state='provisioning';}
      await client.query('COMMIT');return{operation,instance:found.rows[0]};
    }catch(error){await client.query('ROLLBACK');throw error;}finally{client.release();}
  }
  async renewOperationLease(operationId:string,workerId:string,leaseSeconds=60):Promise<boolean>{
    if(!Number.isInteger(leaseSeconds)||leaseSeconds<10||leaseSeconds>600)throw new RepositoryError('invalid_lease','Lease must be 10 to 600 seconds',400);
    const client=await this.pool.connect();
    try{const result=await client.query("UPDATE cloud_operations SET lease_expires_at=now()+($3::int * interval '1 second') WHERE id=$1 AND status='running' AND lease_owner=$2 AND lease_expires_at>now() RETURNING id",[operationId,workerId,leaseSeconds]);return result.rowCount===1;}finally{client.release();}
  }
  async completeOperation(operationId:string,workerId:string,result:{ok:true;instanceState:'running'|'deleted';adapter:string}|{ok:false;code:string;message:string},retryable=false):Promise<'succeeded'|'queued'|'failed'>{
    const client=await this.pool.connect();
    try{
      await client.query('BEGIN');
      const op=await client.query<PgOperation & {attempts:number}>('SELECT * FROM cloud_operations WHERE id=$1 AND status=\'running\' AND lease_owner=$2 FOR UPDATE',[operationId,workerId]);
      if(!op.rows[0])throw new RepositoryError('lease_lost','Worker no longer owns this operation lease',409);
      if(result.ok){
        const state=result.instanceState;
        await client.query('UPDATE cloud_instances SET state=$2,adapter=$3,deleted_at=CASE WHEN $2=\'deleted\' THEN now() ELSE NULL END WHERE id=$1',[op.rows[0].resource_id,state,result.adapter]);
        await client.query("UPDATE cloud_operations SET status='succeeded',completed_at=now(),lease_owner=NULL,lease_expires_at=NULL,last_error=NULL WHERE id=$1",[operationId]);
      }else if('code' in result){
        const attempts=op.rows[0].attempts||1;
        const retry=retryable&&attempts<8;
        await client.query('UPDATE cloud_instances SET state=$2 WHERE id=$1',[op.rows[0].resource_id,retry?(op.rows[0].kind==='compute.instance.delete'?'deleting':'requested'):'failed']);
        await client.query(`UPDATE cloud_operations SET status=$2,completed_at=CASE WHEN $2='failed' THEN now() ELSE NULL END,
          lease_owner=NULL,lease_expires_at=NULL,last_error=$3::jsonb WHERE id=$1`,
          [operationId,retry?'queued':'failed',JSON.stringify({code:result.code,message:result.message})]);
      }
      await client.query('COMMIT');
      return result.ok?'succeeded':(retryable&&(op.rows[0].attempts||1)<8?'queued':'failed');
    }catch(error){await client.query('ROLLBACK');throw error;}finally{client.release();}
  }
  async health():Promise<boolean>{
    const client=await this.pool.connect();
    try{await client.query('SELECT 1');return true;}catch{return false;}finally{client.release();}
  }
  async bootstrapOwner(providedSecret:string,expectedSecret:string):Promise<{token:string;tokenId:string}>{
    const a=new TextEncoder().encode(providedSecret),b=new TextEncoder().encode(expectedSecret);
    let mismatch=a.length^b.length;for(let i=0;i<Math.max(a.length,b.length);i++)mismatch|=(a[i]||0)^(b[i]||0);
    if(!expectedSecret||expectedSecret.length<32||mismatch!==0)throw new RepositoryError('bootstrap_unauthorized','Invalid bootstrap secret',401);
    const token=newRawToken();
    const tokenId=makeId('tok');const tokenHash=await sha256(token);
    const permissions:CloudPermission[]=['projects.read','projects.create','compute.instances.read','compute.instances.create','compute.instances.delete','usage.read','tokens.manage'];
    const client=await this.pool.connect();
    try{
      await client.query('BEGIN');
      await client.query('SELECT id FROM cloud_organizations WHERE id=$1 FOR UPDATE',['org_izakhono']);
      const existing=await client.query<{n:number}>('SELECT COUNT(*)::int AS n FROM cloud_api_tokens WHERE organization_id=$1',['org_izakhono']);
      if(Number(existing.rows[0]?.n||0)>0)throw new RepositoryError('bootstrap_completed','Owner bootstrap has already been completed',409);
      await client.query('INSERT INTO cloud_api_tokens(id,token_hash,organization_id,subject,permissions,project_ids) VALUES($1,$2,$3,$4,$5::jsonb,$6::jsonb)',[tokenId,tokenHash,'org_izakhono','IZAKHONO cloud owner',JSON.stringify(permissions),'[]']);
      await client.query('COMMIT');return{token,tokenId};
    }catch(error){await client.query('ROLLBACK');throw error;}finally{client.release();}
  }
  async issueProjectToken(principal:PgPrincipal,input:{projectId:string;subject:string;permissions:CloudPermission[];expiresInDays?:number}):Promise<{token:string;tokenId:string;expiresAt:string}>{
    requirePermission(principal,'tokens.manage');
    if(!principal.projectIds.includes(input.projectId))throw new RepositoryError('project_not_found','Project not found in caller scope',404);
    const subject=input.subject.trim();
    if(subject.length<2||subject.length>100)throw new RepositoryError('invalid_subject','Token subject must contain 2 to 100 characters',400);
    const allowed:CloudPermission[]=['projects.read','compute.instances.read','compute.instances.create','compute.instances.delete','usage.read'];
    if(!Array.isArray(input.permissions)||input.permissions.length===0||input.permissions.some(p=>!allowed.includes(p)||!principal.permissions.includes(p)))throw new RepositoryError('invalid_permissions','Requested token permissions are not allowed',400);
    const days=input.expiresInDays??90;
    if(!Number.isInteger(days)||days<1||days>365)throw new RepositoryError('invalid_expiry','Token expiry must be between 1 and 365 days',400);
    const token=newRawToken(),tokenId=makeId('tok'),tokenHash=await sha256(token);
    const client=await this.pool.connect();
    try{
      await client.query('BEGIN');
      const project=await client.query('SELECT id FROM cloud_projects WHERE id=$1 AND organization_id=$2',[input.projectId,principal.organizationId]);
      if(!project.rows[0])throw new RepositoryError('project_not_found','Project not found in caller scope',404);
      const expires=(await client.query<{expires_at:string}>("INSERT INTO cloud_api_tokens(id,token_hash,organization_id,subject,permissions,project_ids,expires_at) VALUES($1,$2,$3,$4,$5::jsonb,$6::jsonb,now()+($7::int * interval '1 day')) RETURNING expires_at",[tokenId,tokenHash,principal.organizationId,subject,JSON.stringify(input.permissions),JSON.stringify([input.projectId]),days])).rows[0].expires_at;
      await audit(client,principal,'tokens.issue','allowed',{tokenId,projectId:input.projectId,permissions:input.permissions,expiresAt:expires},input.projectId);
      await client.query('COMMIT');return{token,tokenId,expiresAt:expires};
    }catch(error){await client.query('ROLLBACK');throw error;}finally{client.release();}
  }
  async revokeProjectToken(principal:PgPrincipal,tokenId:string):Promise<void>{
    requirePermission(principal,'tokens.manage');
    if(tokenId===principal.tokenId)throw new RepositoryError('self_revoke_denied','The active owner token cannot revoke itself',409);
    const client=await this.pool.connect();
    try{
      await client.query('BEGIN');
      const result=await client.query("UPDATE cloud_api_tokens SET revoked_at=now() WHERE id=$1 AND organization_id=$2 AND revoked_at IS NULL AND subject<>'IZAKHONO cloud owner' RETURNING id,project_ids",[tokenId,principal.organizationId]);
      if(!result.rows[0])throw new RepositoryError('token_not_found','Revocable project token not found',404);
      await audit(client,principal,'tokens.revoke','allowed',{tokenId},null);
      await client.query('COMMIT');
    }catch(error){await client.query('ROLLBACK');throw error;}finally{client.release();}
  }
  async issueToken(principal:PgPrincipal,input:{subject:string;permissions:CloudPermission[];projectIds:string[];expiresAt?:string}):Promise<{token:string;tokenId:string;expiresAt:string|null}>{
    requirePermission(principal,'tokens.manage');
    const subject=input.subject.trim();
    if(subject.length<2||subject.length>100)throw new RepositoryError('invalid_subject','Token subject must contain 2 to 100 characters',400);
    const allowed:CloudPermission[]=['projects.read','projects.create','compute.instances.read','compute.instances.create','compute.instances.delete','usage.read','tokens.manage'];
    const permissions=[...new Set(input.permissions)];
    if(!permissions.length||permissions.some(p=>!allowed.includes(p)))throw new RepositoryError('invalid_permissions','Token permissions contain an unsupported value',400);
    const projectIds=[...new Set(input.projectIds)];
    if(projectIds.length>100)throw new RepositoryError('invalid_project_scope','A token may be scoped to at most 100 projects',400);
    let expiresAt:string|null=null;
    if(input.expiresAt){
      const expiry=new Date(input.expiresAt);
      if(!Number.isFinite(expiry.getTime())||expiry.getTime()<=Date.now()+60_000||expiry.getTime()>Date.now()+365*24*60*60*1000)throw new RepositoryError('invalid_expiry','Token expiry must be between one minute and one year from now',400);
      expiresAt=expiry.toISOString();
    }else expiresAt=new Date(Date.now()+90*24*60*60*1000).toISOString();
    const client=await this.pool.connect();
    try{
      await client.query('BEGIN');
      if(projectIds.length){
        const scoped=await client.query<{id:string}>('SELECT id FROM cloud_projects WHERE organization_id=$1 AND id=ANY($2::text[])',[principal.organizationId,projectIds]);
        if(scoped.rows.length!==projectIds.length)throw new RepositoryError('invalid_project_scope','One or more projects are outside the organisation',400);
      }
      const bytes=crypto.getRandomValues(new Uint8Array(48));const binary=Array.from(bytes,x=>String.fromCharCode(x)).join('');
      const token='izk_live_'+btoa(binary).replace(/=/g,'').replace(/\\+/g,'-').replace(/\\//g,'_');
      const tokenId=makeId('tok');const tokenHash=await sha256(token);
      await client.query('INSERT INTO cloud_api_tokens(id,token_hash,organization_id,subject,permissions,project_ids,expires_at) VALUES($1,$2,$3,$4,$5::jsonb,$6::jsonb,$7)',[tokenId,tokenHash,principal.organizationId,subject,JSON.stringify(permissions),JSON.stringify(projectIds),expiresAt]);
      await audit(client,principal,'tokens.issue','allowed',{tokenId,subject,permissions,projectIds,expiresAt});
      await client.query('COMMIT');return{token,tokenId,expiresAt};
    }catch(error){await client.query('ROLLBACK');throw error;}finally{client.release();}
  }
  async revokeToken(principal:PgPrincipal,tokenId:string):Promise<void>{
    requirePermission(principal,'tokens.manage');
    if(tokenId===principal.tokenId)throw new RepositoryError('self_revoke_denied','Use a separate owner token to revoke this credential',409);
    const client=await this.pool.connect();
    try{
      await client.query('BEGIN');
      const updated=await client.query('UPDATE cloud_api_tokens SET revoked_at=now() WHERE id=$1 AND organization_id=$2 AND revoked_at IS NULL RETURNING id',[tokenId,principal.organizationId]);
      if(updated.rowCount!==1)throw new RepositoryError('token_not_found','Token not found or already revoked',404);
      await audit(client,principal,'tokens.revoke','allowed',{tokenId});
      await client.query('COMMIT');
    }catch(error){await client.query('ROLLBACK');throw error;}finally{client.release();}
  }
  async listInstances(principal:PgPrincipal,projectId:string):Promise<PgInstance[]>{
    requirePermission(principal,'compute.instances.read');
    if(!principal.projectIds.includes(projectId))throw new RepositoryError('project_not_found','Project not found in caller scope',404);
    const client=await this.pool.connect();
    try{const result=await client.query<PgInstance>("SELECT * FROM cloud_instances WHERE organization_id=$1 AND project_id=$2 AND state!='deleted' ORDER BY created_at DESC",[principal.organizationId,projectId]);return result.rows;}finally{client.release();}
  }
  async getInstance(principal:PgPrincipal,instanceId:string):Promise<PgInstance>{
    requirePermission(principal,'compute.instances.read');
    const client=await this.pool.connect();
    try{const result=await client.query<PgInstance>('SELECT * FROM cloud_instances WHERE id=$1 AND organization_id=$2 AND project_id=ANY($3::text[])',[instanceId,principal.organizationId,principal.projectIds]);if(!result.rows[0])throw new RepositoryError('instance_not_found','Instance not found in caller scope',404);return result.rows[0];}finally{client.release();}
  }
  async getUsage(principal:PgPrincipal,projectId:string){requirePermission(principal,'usage.read');if(!principal.projectIds.includes(projectId))throw new RepositoryError('project_not_found','Project not found in caller scope',404);const client=await this.pool.connect();try{const result=await client.query<any>("SELECT COUNT(*)::int AS instances,COALESCE(SUM(vcpu),0)::int AS vcpu,COALESCE(SUM(memory_mb),0)::bigint AS memory_mb,COALESCE(SUM(disk_gb),0)::int AS disk_gb FROM cloud_instances WHERE organization_id=$1 AND project_id=$2 AND state NOT IN ('deleted','failed')",[principal.organizationId,projectId]);return{projectId,usage:result.rows[0]};}finally{client.release();}}
}
