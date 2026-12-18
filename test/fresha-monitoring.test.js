import test from 'node:test';import assert from 'node:assert/strict';
import {sanitizeHealth,mergeHealth,currentCloudHealth} from '../src/booking/fresha-monitoring.js';
import {createFreshaTelemetry} from '../src/booking/fresha-telemetry.js';
test('hosted monitor strips arbitrary fields and retains failures and recovery across dates',()=>{const a=sanitizeHealth({at:'2026-12-04T16:00Z',bootAt:'2026-12-04T15:00Z',error:'timeout',cookie:'secret',stages:{navigation:{count:1,lastMs:123,maxMs:123,totalMs:123,token:'secret'}}},Date.parse('2026-12-04T16:00Z'));let m=mergeHealth(null,a);m=mergeHealth(m,sanitizeHealth({bootAt:'2026-12-05T00:00Z'},Date.parse('2026-12-05T00:01Z')));assert.equal(m.days['2026-12-04'].errorSamples,1);assert.equal(m.days['2026-12-05'].samples,1);assert.ok(m.alerts.some(x=>x.state==='restarted'));assert.ok(m.alerts.some(x=>x.state==='healthy'));assert.ok(!JSON.stringify(m).includes('secret'));});
test('phase measurements distinguish navigation from service selection',()=>{let now=0;const t=createFreshaTelemetry({root:'.unused',clock:()=>now}),run=t.begin('availability');now=100;run.mark('calendar');now=900;run.mark('service');now=1000;run.end();assert.equal(t.snapshot().stages.availability_calendar.lastMs,800);assert.equal(t.snapshot().stages.availability_service.lastMs,100);assert.equal(t.snapshot().lastOperation.durationMs,1000);});

test('monitor detects stalled requests while heartbeat continues and records missing-sample gaps after recovery',()=>{
 const start=Date.parse('2026-12-18T17:00Z');let m=mergeHealth(null,sanitizeHealth({operationAgeMs:190000},start));assert.equal(currentCloudHealth(m,start).state,'stalled');assert.equal(currentCloudHealth(m,start+151000).state,'unavailable');
 m=mergeHealth(m,sanitizeHealth({operationAgeMs:0},start+200000));assert.equal(currentCloudHealth(m,start+200000).state,'healthy');assert.ok(m.alerts.some(x=>x.state==='monitoring_gap'));assert.ok(m.alerts.some(x=>x.state==='healthy'));
});
