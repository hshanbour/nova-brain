import test from 'node:test';
import assert from 'node:assert/strict';
import {verifyFreshaAvailabilityDate} from '../src/booking/fresha-date-control.js';

function page({legacy=false,pressed='true',missing=false}={}){
 const seen=[];
 const tile={or(){return this;},first(){return this;},async click(){seen.push('click-exact-date');pressed='true';},async waitFor(){if(missing)throw Error('date_control_missing');},async getAttribute(name){assert.equal(name,'aria-pressed');return pressed;}};
 return {seen,getByRole(role,options){seen.push([role,options]);if(role==='button')return {async isVisible(){return legacy;}};return {locator(selector){seen.push(selector);return tile;}};}};
}
test('December availability is tied to a selected full-date tile',async()=>{const p=page();await verifyFreshaAvailabilityDate(p,'2026-12-04');assert.ok(p.seen.includes('button[data-qa="date-tile-2026-12-04"]'));});
test('matching date present but not selected must not authorise its times',async()=>{await assert.rejects(verifyFreshaAvailabilityDate(page({pressed:'false'}),'2026-12-04'),/provider_selected_date_mismatch/);});
test('customer flow can select only the exact requested full date before verifying it',async()=>{const p=page({pressed:'false'});await verifyFreshaAvailabilityDate(p,'2026-12-05',{select:true});assert.ok(p.seen.includes('click-exact-date'));assert.ok(p.seen.includes('button[data-qa="date-tile-2026-12-05"][aria-pressed="true"]'));});
test('missing or unselected date cannot silently fall back to a day number',async()=>{await assert.rejects(verifyFreshaAvailabilityDate(page({missing:true}),'2026-12-04'),/date_control_missing/);await assert.rejects(verifyFreshaAvailabilityDate(page({pressed:null}),'2026-12-04'),/provider_selected_date_mismatch/);});
test('existing full-date control remains supported; impossible dates are refused',async()=>{await verifyFreshaAvailabilityDate(page({legacy:true,pressed:null}),'2026-12-04');await assert.rejects(verifyFreshaAvailabilityDate(page(),'2026-02-30'),/invalid_date/);});
