import type { PgClaimedWork, PgInstance, PostgresCloudRepository } from './postgres-repository.js';

export interface CloudComputeExecutor {
  readonly name:string;
  create(input:{id:string;name:string;profile:{id:string;vcpu:number;memoryMb:number;diskGb:number};image:string;projectId:string}):Promise<void>;
  delete(instance:PgInstance):Promise<void>;
}
export interface ProvisioningWorkerOptions { workerId:string; leaseSeconds?:number; }
export type WorkerResult = {claimed:false}|{claimed:true;operationId:string;status:'succeeded'|'queued'|'failed';error?:string};

/**
 * Processes one durable queue item. This runner has no provider SDK of its own:
 * the executor must be explicitly injected by the verified host runtime.
 * The mock executor is suitable for tests only, never production provisioning.
 */
export class CloudOperationRunner {
  constructor(
    private readonly repository:Pick<PostgresCloudRepository,'claimNextOperation'|'completeOperation'|'renewOperationLease'>,
    private readonly executor:CloudComputeExecutor,
    private readonly options:ProvisioningWorkerOptions,
  ) {
    if(!/^[a-zA-Z0-9._:-]{3,100}$/.test(options.workerId))throw new Error('Invalid worker identity');
    if(options.leaseSeconds!==undefined&&(!Number.isInteger(options.leaseSeconds)||options.leaseSeconds<10||options.leaseSeconds>600))throw new Error('Invalid lease duration');
  }
  async runOnce():Promise<WorkerResult>{
    const leaseSeconds=this.options.leaseSeconds??60;
    const work=await this.repository.claimNextOperation(this.options.workerId,leaseSeconds);
    if(!work)return{claimed:false};
    let leaseLost=false;
    const heartbeat=setInterval(async()=>{
      try{if(!await this.repository.renewOperationLease(work.operation.id,this.options.workerId,leaseSeconds))leaseLost=true;}
      catch{leaseLost=true;}
    },Math.max(3000,Math.floor(leaseSeconds*1000/3)));
    let failure:{code:string;message:string;retryable:boolean}|null=null;
    try{await this.execute(work);}
    catch(error){
      const issue=error as {code?:unknown;message?:unknown;retryable?:unknown};
      failure={code:typeof issue?.code==='string'?issue.code:'executor_error',message:typeof issue?.message==='string'?issue.message:'Compute executor failed',retryable:issue?.retryable!==false};
    }finally{clearInterval(heartbeat);}
    if(leaseLost)throw new Error(`Lease lost while processing operation ${work.operation.id}; another worker may have reclaimed it`);
    if(failure){
      await this.repository.completeOperation(work.operation.id,this.options.workerId,{ok:false,code:failure.code,message:failure.message},failure.retryable);
      return{claimed:true,operationId:work.operation.id,status:failure.retryable?'queued':'failed',error:failure.message};
    }
    const instanceState=work.operation.kind==='compute.instance.delete'?'deleted':'running';
    await this.repository.completeOperation(work.operation.id,this.options.workerId,{ok:true,instanceState,adapter:this.executor.name});
    return{claimed:true,operationId:work.operation.id,status:'succeeded'};
  }
  private async execute(work:PgClaimedWork):Promise<void>{
    const {operation,instance}=work;
    if(operation.kind==='compute.instance.create'){
      await this.executor.create({id:instance.id,name:instance.name,profile:{id:instance.profile_id,vcpu:instance.vcpu,memoryMb:instance.memory_mb,diskGb:instance.disk_gb},image:instance.image,projectId:instance.project_id});
      return;
    }
    if(operation.kind==='compute.instance.delete'){
      await this.executor.delete(instance);
      return;
    }
    const unsupported= new Error(`Unsupported operation kind: ${operation.kind}`) as Error & {code:string;retryable:boolean};
    unsupported.code='unsupported_operation';unsupported.retryable=false;throw unsupported;
  }
}
