import type { FortressPrincipal } from "./access-control.js";
import { FORTRESS_LAYERS, type AssuranceCycle, type Evidence, type Finding } from "./assurance-cycle.js";
import type { FortressAssuranceService } from "./assurance-service.js";

export interface LayerAssessment {
  evidence: Evidence[];
  findings: Finding[];
  summary: string;
}
export type LayerAssessor = (input: {
  tenantId: string; cycleId: string; layerId: number; layerName: string; runId: string;
}) => Promise<LayerAssessment>;
export interface AssuranceJobInput {
  tenantId: string;
  cycleId: string;
  runId: string;
  now?: string;
}
export type AssuranceJobAuthenticator = (input: AssuranceJobInput) => Promise<FortressPrincipal | null>;
export interface AssuranceJobResult {
  ok: true;
  runId: string;
  cycle: AssuranceCycle;
  layerId: number;
  layerStatus: string;
  advanced: boolean;
  blocked: boolean;
  summary: string;
}

/** One bounded scheduler invocation assesses at most one layer. It never performs
 * remediation or risk acceptance. The IZAKHONO Scheduler owns recurrence and retries. */
export async function runFortressAssuranceScheduledJob(
  service: FortressAssuranceService,
  assessor: LayerAssessor,
  input: AssuranceJobInput,
  authenticate: AssuranceJobAuthenticator,
): Promise<AssuranceJobResult> {
  if (!input.tenantId?.trim() || !input.cycleId?.trim() || !input.runId?.trim()) {
    throw new Error("FORTRESS scheduled job requires tenantId, cycleId and runId.");
  }
  if (typeof authenticate !== "function") throw new Error("Trusted IZAKHONO Scheduler run authenticator is required.");
  const principal = await authenticate(input);
  if (!principal?.active || principal.role !== "ASSURANCE_WORKER" ||
      principal.tenantId !== input.tenantId || !principal.id?.trim()) {
    throw new Error("FORTRESS rejected an unauthenticated or cross-tenant scheduler run.");
  }
  let cycle = await service.readCycle(principal,input.tenantId,input.cycleId);
  if (!cycle) cycle = await service.startCycle(principal,input.tenantId,input.cycleId,input.now);
  if (cycle.status === "COMPLETED") {
    const restarted = await service.advance(principal,cycle,input.now);
    return {
      ok:true,runId:input.runId,cycle:restarted.activeCycle,layerId:1,
      layerStatus:restarted.activeCycle.layers[0].status,advanced:true,blocked:false,
      summary:"Completed cycle recovered; next cycle restarted at the outermost layer.",
    };
  }
  const current=cycle.layers[cycle.currentLayerId-1];
  if (current.status === "VERIFIED" || current.status === "RISK_ACCEPTED") {
    const result=await service.advance(principal,cycle,input.now);
    return {
      ok:true,runId:input.runId,cycle:result.activeCycle,layerId:result.activeCycle.currentLayerId,
      layerStatus:result.activeCycle.layers[result.activeCycle.currentLayerId-1].status,
      advanced:true,blocked:false,summary:"Advanced to the next assurance layer.",
    };
  }
  const assessment=await assessor({
    tenantId:input.tenantId,cycleId:input.cycleId,layerId:current.layerId,
    layerName:FORTRESS_LAYERS[current.layerId-1],runId:input.runId,
  });
  if (!assessment || !Array.isArray(assessment.evidence) || !Array.isArray(assessment.findings) || !assessment.summary?.trim()) {
    throw new Error("FORTRESS layer assessor returned an invalid assessment.");
  }
  const hasUnresolved=assessment.findings.some(f=>f.state==="OPEN"||f.state==="IN_PROGRESS");
  const needsOwnerAcceptance=assessment.findings.some(f=>f.state==="RISK_ACCEPTED");
  const status=hasUnresolved||needsOwnerAcceptance?"BLOCKED":"VERIFIED";
  cycle=await service.setLayer(principal,cycle,current.layerId,{
    status,evidence:assessment.evidence,findings:assessment.findings,now:input.now,
  });
  if (status==="BLOCKED") {
    return {
      ok:true,runId:input.runId,cycle,layerId:current.layerId,layerStatus:status,
      advanced:false,blocked:true,summary:needsOwnerAcceptance?"Owner approval is required for residual findings.":assessment.summary,
    };
  }
  const result=await service.advance(principal,cycle,input.now);
  return {
    ok:true,runId:input.runId,cycle:result.activeCycle,layerId:current.layerId,
    layerStatus:"VERIFIED",advanced:true,blocked:false,summary:assessment.summary,
  };
}
