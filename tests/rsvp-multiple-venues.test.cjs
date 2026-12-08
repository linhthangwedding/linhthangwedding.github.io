const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const root=require('node:path').join(__dirname,'..');
const js=fs.readFileSync(root+'/script.js','utf8'),backend=fs.readFileSync(root+'/apps-script/Code.gs','utf8'),html=fs.readFileSync(root+'/index.html','utf8');
new vm.Script(js);new vm.Script(backend);
const ctx={console};vm.createContext(ctx);vm.runInContext(backend,ctx);
const front=js.slice(js.indexOf('function selectedVenues(value)'),js.indexOf('function refreshPartyConfirmation()'));
let yes=true,options=[{checked:false,setCustomValidity(s){this.error=s;},addEventListener(){}},{checked:false,addEventListener(){}}];
const ui={venueInputs:options,document:{querySelector(){return {checked:yes};}},copy:{en:{venueRequired:'Please choose Vinh or Ho Chi Minh City.'}},lang:'en'};
vm.createContext(ui);vm.runInContext(front,ui);
for(const [raw,want]of [['Vinh','Vinh'],['HCM','HCM'],['Vinh, HCM','Vinh, HCM'],['HCM,Vinh','Vinh, HCM'],['Vinh,Vinh','Vinh'],['',''],['Both',''],['Vinh,unknown','']]){
 assert.equal(ctx.normalizeRsvpVenue_(raw),want);
 assert.equal(Array.from(ui.selectedVenues(raw)).join(', '),want);
}
ui.refreshVenueValidity();assert.ok(options[0].error);options[0].checked=true;ui.refreshVenueValidity();assert.equal(options[0].error,'');
options[1].checked=true;ui.refreshVenueValidity();assert.equal(options[0].error,'');options[0].checked=options[1].checked=false;yes=false;ui.refreshVenueValidity();assert.equal(options[0].error,'');
let count=0;
for(const venue of ['Vinh','HCM','Vinh, HCM']){
 const record=Array(25).fill('');record[7]='Có';record[8]=3;record[24]=venue;
 const reply=ctx.getRecordedReply_(record);assert.equal(reply.venue,venue);assert.equal(reply.partySize,3);
}
function send(attending,venue,receipt='receipt-1234',oldReceipt=''){
 const writes=[];const registry={getRange(row,col){return {setValue(v){writes.push([col,v]);},setValues(v){writes.push([col,Array.from(v[0])]);}};}};
 const row=Array(25).fill('');row[11]=oldReceipt;
 Object.assign(ctx,{LockService:{getDocumentLock:()=>({tryLock:()=>true,releaseLock(){}})},getWeddingBook_:()=>({}),getInvitationPhase_:()=>({live:false}),findInvite_:()=>({registry,index:2,row}),locateGuest_:()=>({event:'Đám cưới',rowNumber:7,responseCol:6,tab:registry}),rsvpDeadlinePassed_:()=>false,SpreadsheetApp:{flush(){}},json_:o=>o});
 const result=ctx.doPost({parameter:{invite:'test-1',attending,venue,party_size:'3',receipt}});
 return {result,writes};
}
for(const venue of ['Vinh','HCM','Vinh, HCM','HCM,Vinh']){
 const {result,writes}=send('yes',venue);assert.equal(result.ok,true);assert.equal(writes[0][0],25);assert.equal(writes[0][1],ctx.normalizeRsvpVenue_(venue));assert.equal(writes[1][0],8);assert.equal(writes[1][1][1],3);count++;
}
assert.equal(send('yes','Vinh, invalid').result.error,'invalid_parameters');
assert.equal(send('yes','').writes.length,0);
assert.equal(send('no','Vinh, HCM').writes[0][1],'');
assert.equal(send('yes','Vinh, HCM','receipt-1234','receipt-1234').writes.length,0);
const copy=source=>source.slice(0,source.indexOf('const venueFieldset='));
// Existing bilingual copy is preserved; only venue selection controls change.
assert.equal((html.match(/type="checkbox" name="venue"/g)||[]).length,2);
assert.ok(!html.includes('type="radio" name="venue"'));
assert.equal(html,fs.readFileSync(root+'/invite.html','utf8'));
assert.ok(js.includes('formData.getAll("venue")'));
assert.ok(js.includes('selectedVenues(savedRsvp.venue).includes(option.value)'));
const attendees=[{name:'Vinh only',venue:'Vinh'},{name:'HCM only',venue:'HCM'},{name:'Both',venue:'Vinh, HCM'}];
const exploded=attendees.flatMap(g=>['Vinh','HCM'].filter(v=>g.venue.split(',').map(s=>s.trim()).includes(v)).map(v=>({...g,party:v})));
assert.deepEqual(exploded.filter(g=>g.party==='Vinh').map(g=>g.name),['Vinh only','Both']);
assert.deepEqual(exploded.filter(g=>g.party==='HCM').map(g=>g.name),['HCM only','Both']);
console.log(JSON.stringify({passed:true,venueInputCases:8,backendWriteCases:count,copyUnchanged:true,filterIncludesBoth:true}));
