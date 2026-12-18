// Date evidence from Fresha's observed November and December controls.
// A matching day number alone is insufficient; require the full ISO date and
// its selected state before accepting times or submitting a proposal.
export async function verifyFreshaAvailabilityDate(page,date,{select=false}={}){
 if(!/^20\d{2}-\d{2}-\d{2}$/.test(date)||new Date(date+'T12:00:00Z').toISOString().slice(0,10)!==date)throw Error('invalid_date');
 const legacy=page.getByRole('button',{name:date,exact:true});
 const tile=page.getByRole('group',{name:'Select a date',exact:true}).locator(`button[data-qa="date-tile-${date}"]`);
 await tile.or(legacy).first().waitFor({timeout:12000});
 if(await legacy.isVisible())return;
 if(select&&await tile.getAttribute('aria-pressed')!=='true'){
  await tile.click({noWaitAfter:true});
  await page.getByRole('group',{name:'Select a date',exact:true}).locator(`button[data-qa="date-tile-${date}"][aria-pressed="true"]`).waitFor({timeout:12000});
 }
 if(await tile.getAttribute('aria-pressed')!=='true')throw Error('provider_selected_date_mismatch');
}
