// Cache only positive account evidence for ten minutes. A transient renderer
// failure must fail closed, but must not strand every queued job for five minutes.
export function createBusinessVerification({read,clock=Date.now}) {
  let verified=false,nextCheck=0,pending=null;
  async function verify(){
    if(clock()<nextCheck)return verified;
    if(pending)return pending;
    pending=(async()=>{
      try{const result=await read();verified=result.verified===true;verify.failureReason=verified?null:result.reason||'fresha_business_check_temporarily_unavailable';}
      catch{verified=false;verify.failureReason='fresha_business_check_temporarily_unavailable';}
      nextCheck=clock()+(verified?600000:15000);
      return verified;
    })();
    try{return await pending;}finally{pending=null;}
  }
  verify.reset=()=>{verified=false;nextCheck=0;};
  verify.current=()=>verified;
  return verify;
}
