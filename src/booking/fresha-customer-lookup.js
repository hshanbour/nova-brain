const ORIGIN='https://partners.fresha.com';
const denied=code=>{throw Object.assign(Error(code),{code});};

// Candidate discovery only. A matching contact is not permission to disclose
// booking history, change appointments, or bypass blocked-customer checks.
export function verifyCustomerCandidates(phone,candidates){
 if(!/^\+44\d{10}$/.test(phone))denied('customer_lookup_country_not_supported');
 const unique=new Map();
 for(const c of candidates){
  if(!/^\d{4,20}$/.test(c.id)||c.countryCode!=='+44')denied('customer_lookup_profile_unverified');
  const digits=String(c.phone||'').replace(/[^0-9]/g,'');
  const normalized=digits.startsWith('44')?'+'+digits:digits.startsWith('0')?'+44'+digits.slice(1):'+44'+digits;
  if(normalized===phone)unique.set(c.id,{id:c.id});
 }
 return{state:'customer_candidates_read',match:unique.size===1?'single_exact_contact':unique.size?'ambiguous_contact':'no_exact_contact',candidates:[...unique.values()],identityVerified:false,bookingAccessGranted:false};
}

export async function lookupFreshaCustomer(context,request){
 if(request.source!=='authenticated_whatsapp_inbound'||!/^\+44\d{10}$/.test(request.phone||'')||!/^[a-f0-9]{64}$/.test(request.contactId||''))denied('customer_lookup_scope_invalid');
 let p,stage='customer_lookup_page';
 try{
  p=await context.newPage();p.setDefaultTimeout(15000);p.setDefaultNavigationTimeout(30000);await p.bringToFront();
  const url=new URL('/clients/list',ORIGIN);url.searchParams.set('client-list-query',request.phone);url.searchParams.set('client-list-offset','0');
  stage='customer_lookup_navigation';
  await p.goto(url.href,{waitUntil:'domcontentloaded'});
  let current=new URL(p.url());if(current.origin!==ORIGIN||current.pathname!=='/clients/list'||current.searchParams.get('client-list-query')!==request.phone)denied('customer_lookup_origin_mismatch');
  const links=p.locator('a[href*="/clients/list/drawer/clients/"]'),empty=p.getByText('No clients found',{exact:true});
  stage='customer_lookup_search_results';
  await links.first().or(empty).first().waitFor();
  // No broad directory export or diagnostics containing customer details.
  const paths=await links.evaluateAll(elements=>elements.map(e=>e.getAttribute('href')));
  const ids=[...new Set(paths.map(path=>{const u=new URL(path,ORIGIN);if(u.origin!==ORIGIN)return null;return /^\/clients\/list\/drawer\/clients\/(\d{4,20})$/.exec(u.pathname)?.[1];}).filter(Boolean))];
  if(!ids.length&&!await empty.isVisible())denied('customer_lookup_search_incomplete');
  if(ids.length>8)denied('customer_lookup_too_many_candidates');
  const candidates=[];
  for(const id of ids){
   stage='customer_lookup_profile_navigation';
   const path='/clients/list/'+id+'/edit';await p.goto(ORIGIN+path,{waitUntil:'domcontentloaded'});current=new URL(p.url());
   if(current.origin!==ORIGIN||current.pathname!==path)denied('customer_lookup_profile_origin_mismatch');
   stage='customer_lookup_profile_dialog';
   const d=p.getByRole('dialog',{name:'Edit client',exact:true}).filter({visible:true}).last();await d.waitFor();
   stage='customer_lookup_country';
   await d.getByRole('button',{name:'Country code, United Kingdom +44',exact:true}).first().waitFor();
   stage='customer_lookup_phone';
   const input=d.getByRole('textbox',{name:'Phone',exact:true});await input.waitFor();
   // A fresh navigation can expose an empty field before hydration. Wait for
   // a populated value; never record an empty field as a verified non-match.
   await input.evaluate(el=>new Promise((resolve,reject)=>{let n=0;const timer=setInterval(()=>{if(el.value){clearInterval(timer);resolve();}else if(++n>=40){clearInterval(timer);reject(Error('customer_lookup_profile_loading'));}},100);}));
   candidates.push({id,countryCode:'+44',phone:await input.inputValue()});
  }
  return{...verifyCustomerCandidates(request.phone,candidates),contactId:request.contactId,sourceRecordRef:request.sourceRecordRef,source:'Fresha live client contact fields'};
 }catch(error){
  // Retain only stage/origin evidence. Never log query URLs, contact values,
  // directory snapshots or selector text containing a customer's details.
  error.operationStage=stage;
  try{error.onExpectedOrigin=new URL(p?.url()).origin===ORIGIN;}catch{error.onExpectedOrigin=false;}
  if(error.name==='TimeoutError')error.message=stage+'_timeout';
  throw error;
 }finally{await p?.close().catch(()=>{});}
}
