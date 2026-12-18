// The form is only a cache, never authority to write. Claim synchronously before
// asynchronous work; its expiry timer must not close a page already in use.
export function createPreparedPages({clock=Date.now,schedule=setTimeout,cancel=clearTimeout,lifetime=12*60000}={}){
 const pages=new Map();
 return {
  retain(id,fingerprint,p,extra={}){
   for(const [key,e] of pages){cancel(e.timer);e.p.close().catch(()=>{});pages.delete(key);}
   const e={p,fingerprint,...extra,expires:clock()+lifetime};
   e.timer=schedule(()=>{if(pages.get(id)===e){pages.delete(id);p.close().catch(()=>{});}},lifetime);e.timer.unref?.();pages.set(id,e);
  },
  async take(id,fingerprint){const e=pages.get(id);if(!e)return null;pages.delete(id);cancel(e.timer);
   if(e.fingerprint!==fingerprint){await e.p.close();throw Error('prepared_page_binding_expired');}
   if(e.expires<=clock()||e.p.isClosed?.()){await e.p.close().catch(()=>{});return null;}return e;
  }
 };
}

// This wrapper is only for navigation/read readiness before any Save/Apply.
// A mismatch is never retried, and writes must never be passed to this helper.
export async function retryFreshaRead(read){
 try{return await read(0);}catch(e){if(e.name!=='TimeoutError')throw e;return read(1);}
}
