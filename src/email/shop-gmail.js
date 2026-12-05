import {createGmailService} from './gmail-service.js';
export const SHOP_MAILBOX='sharpcuts.luton@gmail.com';
export const SHOP_OAUTH_PREFIX='sharp-cuts.';
export const SHOP_PROJECT='sharp-cuts-web';

// Separate encrypted tokens; preserve the owner's existing reminder mailbox.
// Read-only Gmail scopes: outbound replies continue through Sender.
export function createShopGmail({config,storage,ownerId,...options}) {
  const scopedStorage={...storage,
    getGmailConnection:id=>storage.getProjectGmailConnection(id,SHOP_PROJECT),
    saveGmailConnection:input=>storage.saveProjectGmailConnection({...input,projectId:SHOP_PROJECT}),
    deleteGmailConnection:id=>storage.deleteProjectGmailConnection(id,SHOP_PROJECT),
  };
  const service=createGmailService({config:{...config,gmail:{...config.gmail,accountEmail:SHOP_MAILBOX}},storage:scopedStorage,ownerId,
    scopes:['https://www.googleapis.com/auth/gmail.readonly'],oauthStatePrefix:SHOP_OAUTH_PREFIX,...options});
  return Object.freeze(Object.fromEntries(['status','startOAuth','completeOAuth','search','readThread','readCustomerReply'].map(key=>[key,service[key].bind(service)])));
}
