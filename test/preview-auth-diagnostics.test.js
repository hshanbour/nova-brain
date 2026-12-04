import test from 'node:test';
import assert from 'node:assert/strict';
import {safeAuthFailure} from '../src/identity/preview-auth.js';
test('auth diagnostics distinguish rejection, origin, and outage without leaking provider bodies',()=>{
  assert.equal(safeAuthFailure(401,{code:'INVALID_EMAIL_OR_PASSWORD'}).code,'INVALID_EMAIL_OR_PASSWORD');
  assert.equal(safeAuthFailure(403,{code:'INVALID_ORIGIN'}).code,'INVALID_ORIGIN');
  assert.equal(safeAuthFailure(429,{}).code,'AUTH_RATE_LIMITED');
  assert.equal(safeAuthFailure(503,{}).code,'AUTH_SERVICE_UNAVAILABLE');
  assert.doesNotMatch(JSON.stringify(safeAuthFailure(400,{code:'secret',message:'password/token/private',token:'private'})),/secret|token|private/);
});
