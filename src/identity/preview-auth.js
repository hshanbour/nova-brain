import {hkdfSync,createHmac,timingSafeEqual} from 'node:crypto';
import {neon} from '@neondatabase/serverless';
import {createAuthServer,handleAuthProxyRequest,extractNeonAuthCookies,serializeSetCookie} from '@neon/auth/server';
import {PREVIEW_AUTH_URL,SYNTHETIC_OWNER_ID,assertSyntheticDatabase,PREVIEW_NEON_BRANCH} from './synthetic-preview.js';
import {ConsoleAccessError} from './console-access.js';
import {readJsonBody} from '../http/body.js';

const silent={debug(){},info(){},warn(){},error(){}};
export function safeAuthFailure(status, body) {
  const code = String(body?.code || body?.error?.code || '');
  const known = {
    INVALID_EMAIL_OR_PASSWORD:'The email or password was not accepted. Use your existing Nova Preview password.',
    EMAIL_NOT_VERIFIED:'Verify your email before signing in.',
    INVALID_ORIGIN:'This Preview address is not authorised by the sign-in service.',
    USER_BANNED:'The sign-in service has restricted this account.',
    TOO_MANY_REQUESTS:'The sign-in service has temporarily limited attempts. Please wait before trying again.',
  };
  return {code:known[code]?code:status===429?'AUTH_RATE_LIMITED':status>=500?'AUTH_SERVICE_UNAVAILABLE':'AUTH_REJECTED',error:known[code]||(status===429?'The sign-in service has temporarily limited attempts.':status>=500?'Nova’s sign-in service is temporarily unavailable.':'Sign-in was rejected. No workspace was opened.')};
}
function json(res,status,value){res.statusCode=status;res.setHeader('Cache-Control','no-store');res.setHeader('Content-Type','application/json');res.setHeader('X-Content-Type-Options','nosniff');res.end(JSON.stringify(value));}
export function workspaceActor(session,environment,workspaceId=SYNTHETIC_OWNER_ID) {
  const user=session?.user;
  const expiry=new Date(session?.session?.expiresAt).getTime();
  if(!user?.id||!session?.session||session.session.userId!==user.id||!Number.isFinite(expiry)||expiry<=Date.now())throw new ConsoleAccessError('console_identity_required');
  if(user.emailVerified!==true||!environment.NOVA_PREVIEW_OWNER_EMAIL||String(user.email).toLowerCase()!==environment.NOVA_PREVIEW_OWNER_EMAIL.toLowerCase()||(environment.NOVA_PREVIEW_OWNER_SUBJECT&&user.id!==environment.NOVA_PREVIEW_OWNER_SUBJECT))throw new ConsoleAccessError('console_workspace_forbidden',403);
  return Object.freeze({ownerId:workspaceId,workspaceId,subject:user.id,role:'owner',issuer:PREVIEW_AUTH_URL});
}
export function createPreviewAuth({environment,serverFactory=createAuthServer,proxy=handleAuthProxyRequest,workspaceId=SYNTHETIC_OWNER_ID,synthetic=true,resolveGuestProject=null}) {
  // Purpose-separated cache-signing key derived from the isolated database's
  // random credential. No shared Production key or new secret-copy workflow.
  const password=new URL(environment.DATABASE_URL).password;
  const cookieSecret=Buffer.from(hkdfSync('sha256',Buffer.from(password),'nova-preview-auth','session-cache-v1',32)).toString('base64');
  const config={baseUrl:PREVIEW_AUTH_URL,cookieSecret,sessionDataTtl:30,sameSite:'strict',log:silent};
  function guestGrant(projectId=null){const payload=Buffer.from(JSON.stringify({workspaceId,subject:environment.NOVA_PREVIEW_OWNER_SUBJECT,expires:Date.now()+90000,purpose:projectId?'project-brief-only':'public-guest-only',projectId})).toString('base64url');return `${payload}.${createHmac('sha256',cookieSecret).update('guest:'+payload).digest('base64url')}`;}
  function readGuestGrant(value){try{const [payload,signature,...extra]=String(value||'').split('.');if(extra.length||!payload||!signature)return false;const actual=Buffer.from(signature,'base64url'),expected=createHmac('sha256',cookieSecret).update('guest:'+payload).digest();if(actual.length!==expected.length||!timingSafeEqual(actual,expected))return false;const data=JSON.parse(Buffer.from(payload,'base64url').toString());return data.workspaceId===workspaceId&&data.subject===environment.NOVA_PREVIEW_OWNER_SUBJECT&&['public-guest-only','project-brief-only'].includes(data.purpose)&&(data.purpose!=='project-brief-only'||/^[a-z0-9-]{1,80}$/.test(data.projectId||''))&&data.expires>Date.now()&&data.expires<Date.now()+91000?data:null;}catch{return false;}}
  const verifyGuestGrant=value=>Boolean(readGuestGrant(value));
  function server(req,res){
    return serverFactory({...config,context:()=>({
      getCookies:()=>extractNeonAuthCookies(req.headers.cookie||''),
      setCookie:(name,value,options)=>{if(res)res.setHeader('Set-Cookie',[...(res.getHeader('Set-Cookie')||[]),serializeSetCookie({name,value,...options})]);},
      getHeader:name=>req.headers[name.toLowerCase()]||null,
      getOrigin:()=>req.headers.origin||'',getFramework:()=> 'nova-node',
    })});
  }
  const authorize=async (req,res)=>{
    if(!req.headers.cookie)throw new ConsoleAccessError('console_identity_required');
    let result;try{result=await server(req,res).getSession({query:{disableCookieCache:'true'}});}catch{throw new ConsoleAccessError('console_identity_unavailable',503);}
    if(result?.error&&!([401,403].includes(result.error.status)))throw new ConsoleAccessError('console_identity_unavailable',503);
    return workspaceActor(result?.data,environment,workspaceId);
  };
  return {authorize,verifyGuestGrant,readGuestGrant,async handle(req,res){
    const pathname=new URL(req.url,'https://preview.invalid').pathname;
    if(pathname==='/api/preview/isolation'&&req.method==='GET'){
      if(!synthetic){try{await authorize(req,res);json(res,200,{synthetic:false,existingWorkspace:true,authUrl:PREVIEW_AUTH_URL,gitBranch:environment.VERCEL_GIT_COMMIT_REF,externalActions:false,privatePhone:false,whatsappSending:false});}catch(e){json(res,e.statusCode||401,{error:'Session verification required.'});}return true;}
      try{const sql=neon(environment.DATABASE_URL);await assertSyntheticDatabase(statement=>sql.query(statement));json(res,200,{synthetic:true,databaseVerified:true,neonBranch:PREVIEW_NEON_BRANCH,authUrl:PREVIEW_AUTH_URL,gitBranch:environment.VERCEL_GIT_COMMIT_REF,externalActions:false,privatePhone:false,whatsappSending:false});}catch{json(res,503,{error:'Preview isolation verification failed.'});}return true;
    }
    if(pathname==='/api/preview/session'){
      try{const actor=await authorize(req,res);json(res,200,{workspaceId:actor.workspaceId,synthetic,externalActions:false});}catch(e){json(res,e.statusCode||401,{code:e.code||'console_identity_required'});}return true;
    }
    if(!pathname.startsWith('/api/auth/'))return false;
    const path=pathname.slice('/api/auth/'.length);
    if(req.method!=='POST'||!['sign-up/email','sign-in/email','sign-out','approve-guest','email-otp/verify-email','email-otp/send-verification-otp','email-otp/request-password-reset','email-otp/reset-password'].includes(path)){json(res,404,{error:'Not found'});return true;}
    const host=String(req.headers['x-forwarded-host']||req.headers.host||'').split(',')[0].trim();
    const origin=req.headers.origin;
    try{if(!origin||new URL(origin).host!==host)throw new Error();}catch{json(res,403,{error:'Same-origin request required.'});return true;}
    try{
      const body=await readJsonBody(req,8192);
      if(path!=='sign-out'&&String(body.email||'').toLowerCase()!==String(environment.NOVA_PREVIEW_OWNER_EMAIL||'').toLowerCase()){json(res,403,{error:'This Preview is reserved for its owner account.'});return true;}
      if(path==='email-otp/send-verification-otp')body.type='email-verification';
      // Only local return paths; do not forward arbitrary redirects or plugins.
      delete body.callbackURL;delete body.redirectTo;
      const guestProjectId=path==='approve-guest'?String(body.projectId||'').trim():'';delete body.projectId;
      const proxyPath=path==='approve-guest'?'sign-in/email':path;
      if(proxyPath==='sign-in/email')body.rememberMe=true;
      const response=await proxy({...config,path:proxyPath,request:new Request(`${origin}/api/auth/${proxyPath}`,{method:'POST',headers:{'content-type':'application/json',origin,cookie:extractNeonAuthCookies(req.headers.cookie||'')},body:JSON.stringify(body)})});
      const cookies=response.headers.getSetCookie();if(cookies.length)res.setHeader('Set-Cookie',cookies);
      if(path==='approve-guest'){
        let data;try{data=await response.json();}catch{}
        const verified=response.ok&&data?.user?.id===environment.NOVA_PREVIEW_OWNER_SUBJECT&&data.user.emailVerified===true;
        if(verified&&guestProjectId&&(!resolveGuestProject||!await resolveGuestProject(guestProjectId))){json(res,403,{error:'The exact project is unavailable in this workspace.'});return true;}
        json(res,verified?200:403,verified?{ok:true,guestApproval:guestGrant(guestProjectId||null)}:{error:'The verified owner must sign in again to approve public guest conversation.'});return true;
      }
      // Never return the provider's session token, password or raw diagnostics.
      let failure;
      if(!response.ok){let body;try{body=await response.json();}catch{}failure=safeAuthFailure(response.status,body);console.warn('Nova Preview sign-in rejected',{status:response.status,code:failure.code,path:proxyPath});}
      json(res,response.status,{ok:response.ok,...failure});
    }catch{json(res,503,{error:'Preview sign-in is temporarily unavailable.'});}
    return true;
  }};
}
