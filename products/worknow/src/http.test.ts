import { strict as assert } from "node:assert";
import { worknowHttpRoute } from "./http.js";
import type { D1PreparedStatement, D1Result, WorknowD1Database } from "./d1-store.js";

class FakeStatement implements D1PreparedStatement {
  constructor(private readonly sql:string, private readonly db:FakeDB) {}
  bind(..._values:unknown[]):D1PreparedStatement { return this; }
  async first<T>():Promise<T|null> { return null; }
  async all<T>():Promise<D1Result<T>> {
    if (this.sql.includes("FROM worknow_vacancies")) return { results:[{
      id:"vac-public",title:"Apprentice",description:"Entry-level role",country_code:"ZA",
      published_at:"2026-11-28T10:00:00Z",employer_name:"Example Employer",
    } as T] };
    return { results:[] };
  }
  async run():Promise<D1Result> { return { success:true }; }
}
class FakeDB implements WorknowD1Database {
  lastSql="";
  prepare(sql:string):D1PreparedStatement { this.lastSql=sql; return new FakeStatement(sql,this); }
  async batch<T>():Promise<Array<D1Result<T>>> { return []; }
}
async function main() {
  const env={ DB:new FakeDB(), WORKNOW_PRIVACY_NOTICE_VERSION:"za-v1" } as any;
  const disabled=await worknowHttpRoute(new Request("https://worknow.test/api/worknow/v1/vacancies"),env);
  assert.equal(disabled?.status,503);
  env.WORKNOW_ENABLED="true";
  const publicResponse=await worknowHttpRoute(new Request("https://worknow.test/api/worknow/v1/vacancies"),env);
  assert.equal(publicResponse?.status,200);
  const publicBody=await publicResponse!.json() as any;
  assert.equal(publicBody.items[0].employerName,"Example Employer");
  assert.match((env.DB as FakeDB).lastSql,/public_display_name_approved_at IS NOT NULL/);
  assert.equal(JSON.stringify(publicBody).includes("tenant_id"),false);
  assert.equal(JSON.stringify(publicBody).includes("tenantId"),false);

  const protectedResponse=await worknowHttpRoute(new Request("https://worknow.test/api/worknow/v1/me/applications/app-1"),env);
  assert.equal(protectedResponse?.status,401);
  const badCookie=await worknowHttpRoute(new Request("https://worknow.test/api/worknow/v1/me/applications/app-1",{
    headers:{cookie:"__Host-izakhono_customer_session=not-a-token"},
  }),env);
  assert.equal(badCookie?.status,401);
  const employerAckUnauth=await worknowHttpRoute(new Request("https://worknow.test/api/worknow/v1/employers/emp-1/applications/app-1/acknowledge",{method:"POST",headers:{origin:"https://worknow.test"}}),env);
  assert.equal(employerAckUnauth?.status,401);
  assert.equal(await worknowHttpRoute(new Request("https://worknow.test/not-worknow"),env),null);
  console.log("WORKNOW HTTP route smoke tests passed");
}
main().catch(error=>{console.error(error);process.exitCode=1;});
