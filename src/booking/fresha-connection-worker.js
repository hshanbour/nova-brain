// Same authenticated Nova worker client; a separate bounded capability prevents
// this browser from dispatching old jobs or acquiring repository-execution rights.
export function createFreshaConnectionWorker({client,session,workerId,ownerLoginMode=false,onProgress=()=>{}}){
  let busy=false;
  return{async runOnce(){
    if(busy)return{worked:false};busy=true;
    try{
      if(ownerLoginMode)return client.request('/api/admin/worker/fresha-operations/next',{workerId,connection:{state:'owner_intervention_required',localOnly:false}});
      onProgress('legacy_claim');const job=await client.request('/api/admin/worker/fresha/next',{workerId});
      if(!job.worked){onProgress('inspect_connection');const connection=await session.inspect();onProgress('operation_claim');const next=await client.request('/api/admin/worker/fresha-operations/next',{workerId,connection});if(!next.worked)return next;onProgress('provider_'+next.operation);const result=await session.runOperation(next.operation,next.request);if(session.telemetry)result.timing=session.telemetry.snapshot();onProgress('receipt');return client.request('/api/admin/worker/fresha-operations/complete',{...next,workerId,result});}
      if(!['inspect_connection','inspect_availability','test_prepare','test_create','test_read','test_reschedule','test_cancel'].includes(job.operation)||!job.taskId?.startsWith('fresha_'))throw Object.assign(Error('Unexpected Fresha operation.'),{code:'fresha_operation_forbidden'});
      const result=job.operation.startsWith('test_')?await session.runControlledTest(job.operation,job.previous):job.operation==='inspect_availability'?await session.inspectAvailableTimes():await session.inspect();
      return await client.request('/api/admin/worker/fresha/complete',{taskId:job.taskId,workerId,leaseToken:job.leaseToken,version:job.version,result});
    }finally{busy=false;}
  }};
}
