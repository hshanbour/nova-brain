const $=id=>document.getElementById(id);
async function session(){const r=await fetch('/api/preview/session',{cache:'no-store'});$('open').hidden=!r.ok;if(r.ok)$('status').textContent='Verified. Your authorised Preview workspace is ready.';return r.ok;}
async function act(path,body){
  document.querySelectorAll('button').forEach(b=>b.disabled=true);
  try{const r=await fetch('/api/auth/'+path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});const data=await r.json();if(!r.ok)throw new Error(data.error||'Sign-in failed.');$('password').value='';$('code').value='';$('status').textContent=path==='sign-up/email'?'Check your email and enter the verification code below.':path==='email-otp/send-verification-otp'?'Check your email for a new code.':path==='sign-out'?'Signed out.':'Done. Checking your workspace…';if(path!=='sign-out')await session();else $('open').hidden=true;}
  catch(e){$('status').textContent=e.message;}finally{document.querySelectorAll('button').forEach(b=>b.disabled=false);}
}
$('login').onsubmit=e=>{e.preventDefault();act('sign-in/email',{email:$('email').value.trim(),password:$('password').value});};
$('signup').onclick=()=>{if($('login').reportValidity())act('sign-up/email',{email:$('email').value.trim(),password:$('password').value,name:'Preview Owner'});};
$('verify').onclick=()=>act('email-otp/verify-email',{email:$('email').value.trim(),otp:$('code').value.trim()});
$('resend').onclick=()=>act('email-otp/send-verification-otp',{email:$('email').value.trim(),type:'email-verification'});
$('signout').onclick=()=>act('sign-out',{});
session().catch(()=>{$('status').textContent='Sign-in service is unavailable. Please retry later.';});

async function recover(path,body){
 document.querySelectorAll('button').forEach(b=>b.disabled=true);
 try{const r=await fetch('/api/auth/email-otp/'+path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}),d=await r.json();if(!r.ok)throw Error(d.error||'Account recovery is unavailable.');
 $('status').textContent=path==='request-password-reset'?'Check your account email for the password-reset code. Enter it below, not in chat.':'Password reset completed. Sign in above with your new password.';
 if(path==='reset-password')for(const id of ['password','newpassword','confirmpassword','resetcode'])$(id).value='';
 }catch(e){$('status').textContent=e.message;}finally{document.querySelectorAll('button').forEach(b=>b.disabled=false);}
}
$('requestreset').onclick=()=>{if($('email').reportValidity())recover('request-password-reset',{email:$('email').value.trim()});};
$('resetform').onsubmit=e=>{e.preventDefault();if($('newpassword').value!==$('confirmpassword').value){$('status').textContent='The new passwords do not match.';return;}recover('reset-password',{email:$('email').value.trim(),otp:$('resetcode').value.trim(),password:$('newpassword').value});};
