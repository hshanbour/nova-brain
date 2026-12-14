import test from 'node:test';
import assert from 'node:assert/strict';
import {errorAfterSuccessfulPoll} from '../src/booking/fresha-poll-health.js';
test('idle success clears a transport failure without clearing provider failure',()=>{
 assert.equal(errorAfterSuccessfulPoll('connection_check_failed',{worked:false}),null);
 assert.equal(errorAfterSuccessfulPoll('provider_operation_blocked',{worked:false}),'provider_operation_blocked');
 assert.equal(errorAfterSuccessfulPoll(null,{worked:false}),null);
 assert.equal(errorAfterSuccessfulPoll(null,{operation:'booking_commit',status:'blocked'}),'provider_operation_blocked');
 assert.equal(errorAfterSuccessfulPoll('provider_operation_blocked',{operation:'booking_reconcile',status:'completed'}),null);
});
