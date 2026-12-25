import { readFileSync } from 'node:fs'
// Runs the real Deno entry file (or the deployable bundle: CUE_ENTRY=.deploy/api/index.ts) against a local PostgreSQL with password
// logins, a stand-in Vault and a stand-in sign-in service. Needs Deno (DENO_BIN) and a local PostgreSQL; run as root in CI-like boxes.
import { execFileSync, spawn } from 'node:child_process'
import { existsSync, mkdtempSync, readdirSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'; import { join } from 'node:path'
import { randomBytes, randomUUID } from 'node:crypto'
import postgres from 'postgres'
const REPO=process.cwd(), BIN=['/usr/lib/postgresql/17/bin','/usr/lib/postgresql/16/bin'].find(existsSync), ENTRY=process.env.CUE_ENTRY ?? 'supabase/functions/api/index.ts', DENO=process.env.DENO_BIN ?? 'deno', PG=54332, AUTH=54333
const A='11111111-1111-4111-8111-1111111111a1', B='22222222-2222-4222-8222-2222222222b1'
const dir=mkdtempSync(join(tmpdir(),'cue-smoke-')); execFileSync('chown',['postgres',dir])
execFileSync('su',['postgres','-c',`${BIN}/initdb -D ${dir} -A trust -U postgres`],{stdio:'pipe'})
const server=spawn('su',['postgres','-c',`${BIN}/postgres -D ${dir} -p ${PG} -c listen_addresses=127.0.0.1 -c unix_socket_directories=${dir}`],{stdio:'ignore'})
let owner=postgres({host:'127.0.0.1',port:PG,user:'postgres',database:'postgres',max:1,onnotice:()=>{}})
for(let i=0;;i++){try{await owner`select 1`;break}catch(e){if(i>50)throw e;await new Promise(r=>setTimeout(r,200))}}
for(const f of readdirSync(REPO+'/supabase/migrations').sort()) await owner.file(join(REPO,'supabase/migrations',f))
const ownerPw=randomBytes(12).toString('hex'), svcPw=randomBytes(32).toString('hex')
await owner.unsafe(`alter role postgres password '${ownerPw}'; alter role cue_service password '${svcPw}';
  create schema vault; create table vault.decrypted_secrets(name text primary key, decrypted_secret text); insert into vault.decrypted_secrets values('cue_service_login','${svcPw}')`)
await owner.end()
execFileSync('su',['postgres','-c',`printf 'host all all 127.0.0.1/32 scram-sha-256\\n' > ${dir}/pg_hba.conf && ${BIN}/pg_ctl -D ${dir} reload`],{stdio:'pipe'})
owner=postgres({host:'127.0.0.1',port:PG,user:'postgres',password:ownerPw,database:'postgres',max:1,onnotice:()=>{}})
let wrongPw=false; try{ const x=postgres({host:'127.0.0.1',port:PG,user:'cue_service',password:'wrong',database:'postgres',max:1}); await x`select 1`; await x.end() }catch{ wrongPw=true }
// Tokens shaped like Supabase's: the middle part carries `amr`, the steps of this session with their times.
const jwt=(sub,amr)=>'h.'+Buffer.from(JSON.stringify({sub,amr})).toString('base64url')+'.s', nowS=Math.floor(Date.now()/1000)
const TOK_A=jwt(A,[{method:'otp',timestamp:nowS}]), TOK_B=jwt(B,[{method:'otp',timestamp:nowS}]), TOK_A_RENEWED=jwt(A,[{method:'otp',timestamp:nowS-11*60},{method:'token_refresh',timestamp:nowS}])
const TOKENS={[TOK_A]:A,[TOK_B]:B,[TOK_A_RENEWED]:A}
let seenKey=''
const auth=createServer((req,res)=>{ seenKey=req.headers.apikey??''; const t=(req.headers.authorization??'').replace('Bearer ','')
  // Like Supabase: last_sign_in_at is "now" on every answer (it moves on each token renewal), so it must not be what the service trusts.
  const id=req.url==='/auth/v1/user'&&TOKENS[t]; res.writeHead(id?200:401,{'content-type':'application/json'}); res.end(JSON.stringify(id?{id,last_sign_in_at:new Date().toISOString()}:{msg:'no'})) }).listen(AUTH,'127.0.0.1')
const ownerUrl=`postgresql://postgres:${ownerPw}@127.0.0.1:${PG}/postgres`
const start=(extra,port)=>{ const p=spawn(DENO,['run','--allow-net','--allow-env','--no-prompt',join(REPO,ENTRY)],
  {env:{...process.env,DENO_CERT:process.env.HOME+'/.ccr/ca-bundle.crt',DENO_SERVE_ADDRESS:`tcp:127.0.0.1:${port}`,NO_PROXY:'127.0.0.1,localhost',no_proxy:'127.0.0.1,localhost',SUPABASE_DB_URL:ownerUrl,SUPABASE_URL:`http://127.0.0.1:${AUTH}`,SUPABASE_PUBLISHABLE_KEYS:'{"default":"sb_publishable_test"}',...extra},stdio:['ignore','pipe','pipe']})
  let out=''; p.stdout.on('data',d=>out+=d); p.stderr.on('data',d=>out+=d); p.out=()=>out; return p }
const up=async port=>{ for(let i=0;i<150;i++){ try{ await fetch(`http://127.0.0.1:${port}/api/v1/health`); return true }catch{ await new Promise(r=>setTimeout(r,200)) } } return false }
const canon=v=>JSON.stringify(v,(k,x)=>x&&typeof x==='object'&&!Array.isArray(x)?Object.fromEntries(Object.entries(x).sort(([a],[b])=>a<b?-1:1)):x)
const results=[]; const check=(name,ok,detail='')=>{ results.push(ok); console.log((ok?'PASS ':'FAIL ')+name+(detail?'  '+detail:'')) }
const call=async(port,method,path,{tok,body,key=randomUUID(),origin,version}={})=>{ const h={}; if(tok)h.authorization='Bearer '+tok; if(origin)h.origin=origin; if(version!=null)h['if-match']='"'+version+'"'
  if(method!=='GET'&&method!=='OPTIONS'){h['idempotency-key']=key;h['content-type']='application/json'}
  const r=await fetch(`http://127.0.0.1:${port}/api/v1${path}`,{method,headers:h,body:body?JSON.stringify(body):undefined}); let j=null; try{j=await r.json()}catch{}; return {status:r.status,json:j,headers:r.headers} }

const svc=start({},8791); const ok=await up(8791)
check('the entry file starts under Deno',ok, ok?'':svc.out().slice(-600))
check('a wrong password is refused by this database (so the Vault password is really used)',wrongPw)
let r=await call(8791,'GET','/health'); check('health is 200',r.status===200&&r.json?.data?.ok===true,String(r.status))
r=await call(8791,'GET','/account',{tok:'nope'}); check('a bad token is 401 E13',r.status===401&&r.json?.error?.code==='E13',`${r.status} ${r.json?.error?.code}`)
check('the sign-in check sent the publishable key',seenKey==='sb_publishable_test',seenKey)
r=await call(8791,'GET','/account',{tok:TOK_A}); check('a signed-in member with no account is 404 E01',r.status===404&&r.json?.error?.code==='E01',`${r.status} ${r.json?.error?.code}`)
r=await call(8791,'POST','/account',{tok:TOK_A,body:{displayName:'Founder A',adult:true,noticeVersion:'founder-test-2027-05'}}); check('account A is created',r.status===201,String(r.status)+' '+JSON.stringify(r.json?.error??''))
r=await call(8791,'POST','/account',{tok:TOK_B,body:{displayName:'Founder B',adult:true,noticeVersion:'founder-test-2027-05'}}); check('account B is created',r.status===201,String(r.status))
const key=randomUUID(), cap={sourceKind:'typed',person:{displayName:'Kemi Ade',noticeRef:'Met in person',tie:2},task:{direction:'mine',action:'promise',summary:'Send samples',tags:['zobo'],dueOn:'2026-12-28'},fact:{body:'Buys for two supermarkets',tags:['retail']},event:{kind:'met',happenedAt:new Date(Date.now()-3600e3).toISOString(),summary:'Tasting'}}
const made=await call(8791,'POST','/capture',{tok:TOK_A,body:cap,key}); check('a capture saves (jsonb through the production driver under Deno)',made.status===201,String(made.status)+' '+JSON.stringify(made.json?.error??''))
const again=await call(8791,'POST','/capture',{tok:TOK_A,body:cap,key}); check('the same capture sent twice returns the stored receipt',again.status===201&&canon(again.json?.data)===canon(made.json?.data),String(again.status))
const pid=made.json?.data?.person?.id
const rows=await owner`select count(*)::int n from cue.people where owner_id=${A}`; check('and saved one person, not two',rows[0].n===1,String(rows[0].n))
r=await call(8791,'GET','/people/'+pid,{tok:TOK_A}); check('A reads the person',r.status===200,String(r.status))
r=await call(8791,'GET','/people/'+pid,{tok:TOK_B}); check("B asking for A's person gets 404 E14",r.status===404&&r.json?.error?.code==='E14',`${r.status} ${r.json?.error?.code}`)
r=await call(8791,'GET','/people',{tok:TOK_B}); check("B's list is empty",r.status===200&&JSON.stringify(r.json?.data).includes('[]')&&!JSON.stringify(r.json).includes('Kemi'),String(r.status))
// Release 2A: a meeting through the production driver (its event, place and note come back as an object, not text)
const today=new Intl.DateTimeFormat('en-CA',{timeZone:'Africa/Lagos'}).format(new Date())
const met=await call(8791,'POST','/meetings',{tok:TOK_A,body:{personId:pid,metOn:today,event:'Smoke Forum',venue:'Abuja',note:'A private note'}}); check('a meeting saves',met.status===201,String(met.status)+' '+JSON.stringify(met.json?.error??''))
r=await call(8791,'GET','/people/'+pid,{tok:TOK_A}); { const line=(r.json?.data?.events??[]).find(e=>e.id===met.json?.data?.id); check('and reads back with its event, place and note as an object',line?.meeting?.event==='Smoke Forum'&&line?.meeting?.venue==='Abuja'&&line?.meeting?.note==='A private note'&&line?.summary==='Smoke Forum · Abuja',JSON.stringify(line?.meeting)) }
r=await call(8791,'PATCH','/meetings/'+met.json?.data?.id,{tok:TOK_B,version:met.json?.data?.version,body:{note:'planted'}}); check("B editing A's meeting gets 404 E14",r.status===404&&r.json?.error?.code==='E14',`${r.status} ${r.json?.error?.code}`)
r=await call(8791,'PATCH','/meetings/'+met.json?.data?.id,{tok:TOK_A,version:met.json?.data?.version,body:{venue:'Lagos'}}); check('A edits the meeting',r.status===200,String(r.status)+' '+JSON.stringify(r.json?.error??''))
r=await call(8791,'POST','/erase',{tok:TOK_A,body:{kind:'meeting',id:met.json?.data?.id}}); check('A deletes the meeting and gets a receipt',r.status===200&&/^[0-9A-F]{4}-[0-9A-F]{4}$/.test(r.json?.data?.code??''),String(r.status)+' '+JSON.stringify(r.json?.error??''))
r=await call(8791,'POST','/people',{tok:TOK_A,body:{displayName:'Card Person',noticeRef:'n',website:'example.org',workAddress:'12 Marina Road',source:'card'}}); const cardPid=r.json?.data?.id
r=await call(8791,'GET','/people/'+cardPid,{tok:TOK_A}); check('a person from a card keeps the website, work address and source',r.json?.data?.person?.source==='card'&&r.json?.data?.person?.website==='example.org'&&r.json?.data?.person?.workAddress==='12 Marina Road',JSON.stringify(r.json?.data?.person??r.json?.error))
// Release 2D.1: several numbers through the production driver under Deno (a list sent to a database function)
{ let r2=await call(8791,'POST','/people',{tok:TOK_A,body:{displayName:'Numbers Person',noticeRef:'n',phones:[{value:'+2348030000091',label:'office'},{value:'+2348030000092',main:true,whatsapp:true}],emails:[{value:'Numbers@Example.test'}]}})
  check('a person with two numbers and an email saves',r2.status===201,String(r2.status)+' '+JSON.stringify(r2.json?.error??''))
  const got=(await call(8791,'GET','/people/'+r2.json?.data?.id,{tok:TOK_A})).json?.data?.person
  check('the main number leads and carries its WhatsApp mark; the email is kept in small letters',got?.phones?.length===2&&got.phones[0].value==='+2348030000092'&&got.phones[0].whatsapp===true&&got.phones[0].main===true&&got.phones[1].label==='office'&&got.phoneE164==='+2348030000092'&&got.emails?.[0]?.value==='numbers@example.test',JSON.stringify(got?.phones))
  r2=await call(8791,'PATCH','/people/'+got.id,{tok:TOK_A,version:got.version,body:{phoneE164:''}}); const after=(await call(8791,'GET','/people/'+got.id,{tok:TOK_A})).json?.data?.person
  check('clearing the main number promotes the other',r2.status===200&&after?.phones?.length===1&&after.phones[0].main===true&&after.phoneE164==='+2348030000091',`${r2.status} ${JSON.stringify(after?.phones)}`)
  const acct=(await call(8791,'GET','/account',{tok:TOK_A})).json?.data; check('the account carries a card colour',acct?.cardColour==='violet',String(acct?.cardColour)) }
// Release 2B: a photo through the production driver under Deno (bytes into and out of the database as base64)
{ const picture=readFileSync(new URL('../fixtures/pictures.ts',import.meta.url),'utf8').match(/export const dressed = b\("([^"]+)"\)/)[1]
  const mt=await call(8791,'POST','/meetings',{tok:TOK_A,body:{personId:pid,metOn:today,event:'Photo Forum'}})
  r=await call(8791,'POST','/meetings/'+mt.json?.data?.id+'/photo',{tok:TOK_A,body:{jpeg:picture,consent:true}}); check('photos are off for a new account (E18)',r.status===403&&r.json?.error?.code==='E18',`${r.status} ${r.json?.error?.code}`)
  await owner`update cue.accounts set photos = true where id = ${A}`
  r=await call(8791,'POST','/meetings/'+mt.json?.data?.id+'/photo',{tok:TOK_A,body:{jpeg:picture,consent:true}}); const photoId=r.json?.data?.id; check('with photos on, a selfie saves',r.status===201&&!!photoId,String(r.status)+' '+JSON.stringify(r.json?.error??''))
  r=await call(8791,'GET','/photos/'+photoId,{tok:TOK_A}); const back=Buffer.from(r.json?.data?.jpeg??'','base64')
  check('and comes back as a JPEG without the location, camera details or comment it arrived with',r.status===200&&back[0]===0xff&&back[1]===0xd8&&back.at(-1)===0xd9&&!/EXIFMARKER|COMMENTMARKER|XMPMARKER|ICCMARKER/.test(back.toString('latin1'))&&back.length>2000&&back.length<Buffer.from(picture,'base64').length,`${r.status} ${back.length}`)
  const kept=await owner`select bytes, octet_length(jpeg) as len, width, height from cue.photos where id = ${photoId}`; check('the stored bytes are exactly what is served',kept[0]?.len===back.length&&kept[0]?.bytes===back.length&&kept[0]?.width===320&&kept[0]?.height===240,JSON.stringify(kept[0]))
  r=await call(8791,'GET','/photos/'+photoId,{tok:TOK_B}); check("B asking for A's photo gets 404 E14",r.status===404&&r.json?.error?.code==='E14',`${r.status} ${r.json?.error?.code}`)
  r=await call(8791,'POST','/meetings/'+mt.json?.data?.id+'/photo',{tok:TOK_A,body:{jpeg:Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>').toString('base64'),consent:true}}); check('an SVG is refused',r.status===422,String(r.status))
  // Repair 2: the picture is read and written out again under Deno too; a file that only looks like a photo is refused.
  const fixture=name=>readFileSync(new URL('../fixtures/pictures.ts',import.meta.url),'utf8').match(new RegExp('export const '+name+' = b\\("([^"]+)"\\)'))[1]
  r=await call(8791,'POST','/meetings/'+mt.json?.data?.id+'/photo',{tok:TOK_A,body:{jpeg:fixture('pageInTable'),consent:true}}); check('a file built like a JPEG with a web page inside is refused (422 E00)',r.status===422&&r.json?.error?.code==='E00',`${r.status} ${r.json?.error?.code}`)
  check('the stored photo is the plain picture written afresh, the same bytes the plain file gives',back.length===3505&&back.subarray(0,4).toString('hex')==='ffd8ffe0'&&!/Exif|MARKER|script/.test(back.toString('latin1')),String(back.length))
  r=await call(8791,'POST','/erase',{tok:TOK_A,body:{kind:'photo',id:photoId}}); check('A deletes the photo and gets a receipt',r.status===200&&/^[0-9A-F]{4}-[0-9A-F]{4}$/.test(r.json?.data?.code??''),String(r.status)) }
// Release 2D.2: a contact photo, a merge and its undo, through the production driver under Deno (two lists and an object sent to a database function, and a record read back)
{ const face=readFileSync(new URL('../fixtures/pictures.ts',import.meta.url),'utf8').match(/export const face = b\("([^"]+)"\)/)[1]
  const mk=async body=>(await call(8791,'POST','/people',{tok:TOK_A,body:{noticeRef:'n',keepSeparate:true,...body}})).json?.data?.id
  const keep=await mk({displayName:'Merge Kept',organisation:'Old Co',phoneE164:'+2348030000081'}), other=await mk({displayName:'Merge Other',organisation:'New Co',phones:[{value:'+2348030000082',main:true,whatsapp:true}],emails:[{value:'other@example.test'}]})
  r=await call(8791,'POST','/people/'+keep+'/photo',{tok:TOK_A,body:{jpeg:face,consent:true}}); const kFace=r.json?.data?.id; check('a contact photo saves',r.status===201&&!!kFace,String(r.status)+' '+JSON.stringify(r.json?.error??''))
  r=await call(8791,'POST','/people/'+other+'/photo',{tok:TOK_A,body:{jpeg:face,consent:true}}); const oFace=r.json?.data?.id
  await call(8791,'POST','/facts',{tok:TOK_A,body:{personId:other,kind:'note',body:'came across',sourceKind:'Conversation'}})
  const kv=(await call(8791,'GET','/people/'+keep,{tok:TOK_A})).json?.data?.person?.version, ov=(await call(8791,'GET','/people/'+other,{tok:TOK_A})).json?.data?.person?.version
  const mKey=randomUUID(), mBody={otherId:other,otherVersion:ov,organisation:'New Co',phones:[{value:'+2348030000081',main:true},{value:'+2348030000082',whatsapp:true,label:'office'}],emails:[{value:'other@example.test',main:true}]}
  const m=await call(8791,'POST','/people/'+keep+'/merge',{tok:TOK_A,version:kv,key:mKey,body:mBody}); check('two contacts merge',m.status===200&&!!m.json?.data?.mergeId&&/^[0-9A-F]{4}-[0-9A-F]{4}$/.test(m.json?.data?.code??''),String(m.status)+' '+JSON.stringify(m.json?.error??''))
  const m2=await call(8791,'POST','/people/'+keep+'/merge',{tok:TOK_A,version:kv,key:mKey,body:mBody}); check('the same merge sent twice returns the stored answer',canon(m2.json?.data)===canon(m.json?.data),String(m2.status))
  let got=(await call(8791,'GET','/people/'+keep,{tok:TOK_A})).json?.data
  check('the kept contact has the chosen details, both numbers, the note, its photo, and says it can be undone',got?.person?.organisation==='New Co'&&got.person.phones?.length===2&&got.person.email==='other@example.test'&&got.facts?.length===1&&got.person.photoId===kFace&&got.person.merges?.length===1&&got.person.merges[0].name==='Merge Other',JSON.stringify(got?.person?.merges))
  r=await call(8791,'GET','/people/'+other,{tok:TOK_A}); check('the other contact is gone',r.status===404,String(r.status))
  r=await call(8791,'GET','/photos/'+oFace,{tok:TOK_A}); check('its photo, set aside, is not served',r.status===404,String(r.status))
  { const tk=await call(8791,'POST','/export',{tok:TOK_A}), copy=(await call(8791,'GET','/export/'+tk.json?.data?.ticket,{tok:TOK_A})).json?.data
    check('the export lists the merge with the other contact as it was, and no picture',copy?.merges?.length===1&&copy.merges[0].other?.displayName==='Merge Other'&&copy.merges[0].other?.numbersAndEmails?.length===2&&copy.photos?.contacts===1&&copy.photos?.setAside===1&&!JSON.stringify(copy).includes(face.slice(0,80)),JSON.stringify([copy?.merges?.[0]?.other,copy?.photos])) }
  r=await call(8791,'POST','/merges/'+m.json?.data?.mergeId+'/undo',{tok:TOK_B}); check("B cannot undo A's merge (404 E14)",r.status===404&&r.json?.error?.code==='E14',`${r.status} ${r.json?.error?.code}`)
  r=await call(8791,'POST','/merges/'+m.json?.data?.mergeId+'/undo',{tok:TOK_A}); check('A undoes the merge',r.status===200&&r.json?.data?.restoredId===other,String(r.status)+' '+JSON.stringify(r.json?.error??''))
  got=(await call(8791,'GET','/people/'+other,{tok:TOK_A})).json?.data; const k2=(await call(8791,'GET','/people/'+keep,{tok:TOK_A})).json?.data
  check('the other contact is back with its note, number, mark and photo; the kept contact is as it was',got?.person?.displayName==='Merge Other'&&got.facts?.length===1&&got.person.phones?.[0]?.whatsapp===true&&got.person.photoId===oFace&&k2?.person?.organisation==='Old Co'&&k2.person.phones?.length===1&&k2.person.email===''&&k2.person.merges?.length===0&&k2.facts?.length===0,JSON.stringify([got?.person?.phones,k2?.person?.phones,k2?.person?.organisation]))
  const acct=(await call(8791,'GET','/account',{tok:TOK_A})).json?.data; check('the account says how long a merge can be undone, and is on the current notice',acct?.undoDays===30&&acct?.noticeCurrent===true,JSON.stringify(acct)) }
// Release 2E.2: the member's own cards, through the real entry under Deno on real PostgreSQL.
{ const acct=(await call(8791,'GET','/account',{tok:TOK_A})).json?.data; check('a new account has no cards and may keep six',Array.isArray(acct?.cards)&&acct.cards.length===0&&acct?.maxCards===6,JSON.stringify([acct?.cards,acct?.maxCards]))
  const mine=[{label:'Harbour',displayName:'Ngozi Adeyemi',roleTitle:'Managing Director',organisation:'Harbour Logistics',phones:['+2348005550142'],email:'ngozi@harbour.example',website:'harbour.example',city:'Lagos',colour:'violet',hidden:['city']},{displayName:'Ngozi Adeyemi',organisation:'Brightfield Farms',colour:'green'}]
  r=await call(8791,'POST','/account/cards',{tok:TOK_A,version:acct?.version,body:{cards:mine}}); check('two of the member’s own cards are saved',r.status===200&&r.json?.data?.cards===undefined&&r.json.data.version===acct.version+1,`${r.status} ${JSON.stringify(r.json?.error??'')}`)
  const back=(await call(8791,'GET','/account',{tok:TOK_A})).json?.data; check('and read back in order with the line switched off',back?.cards?.[0]?.organisation==='Harbour Logistics'&&back.cards[0].hidden?.[0]==='city'&&back.cards[1].organisation==='Brightfield Farms',JSON.stringify(back?.cards))
  r=await call(8791,'POST','/account/cards',{tok:TOK_A,version:acct?.version,body:{cards:[]}}); check('a save from a stale copy is refused (412 E15)',r.status===412&&r.json?.error?.code==='E15',`${r.status} ${r.json?.error?.code}`)
  r=await call(8791,'POST','/account/cards',{tok:TOK_A,version:back?.version,body:{cards:Array.from({length:7},()=>mine[1])}}); check('a seventh card is refused',r.status===422,String(r.status))
  const other=(await call(8791,'GET','/account',{tok:TOK_B})).json?.data; check('the other member sees none of them',Array.isArray(other?.cards)&&other.cards.length===0,JSON.stringify(other?.cards))
  check('the cards table holds exactly those two rows, both the member’s',(await owner`select count(*)::int n from cue.own_cards where owner_id=${A}`)[0].n===2&&(await owner`select count(*)::int n from cue.own_cards`)[0].n===2) }
// Release 2E.3: a contact's other cards, through the real entry under Deno on real PostgreSQL.
{ const mk=async name=>(await call(8791,'POST','/people',{tok:TOK_A,body:{displayName:name,noticeRef:'n',keepSeparate:true,organisation:name+' Co'}})).json?.data
  const one=await mk('Cards Keep'), two=await mk('Cards Gone'); const card=o=>({roleTitle:'Founder',organisation:o,phones:['+2348005550177'],emails:['a@example.test']})
  r=await call(8791,'PATCH','/people/'+one.id,{tok:TOK_A,version:one.version,body:{otherCards:[card('Second Co')]}}); check('a contact is given another card',r.status===200&&r.json?.data?.version===one.version+1,`${r.status} ${JSON.stringify(r.json?.error??'')}`)
  r=await call(8791,'PATCH','/people/'+two.id,{tok:TOK_A,version:two.version,body:{otherCards:[card('Third Co')]}}); const twoV=r.json?.data?.version
  let got=(await call(8791,'GET','/people/'+one.id,{tok:TOK_A})).json?.data?.person; check('and it is read back with the person',got?.otherCards?.[0]?.organisation==='Second Co'&&got.organisation==='Cards Keep Co',JSON.stringify(got?.otherCards))
  r=await call(8791,'GET','/people/'+one.id,{tok:TOK_B}); check('the other member cannot read that contact or its cards',r.status===404,String(r.status))
  r=await call(8791,'POST','/people/'+one.id+'/merge',{tok:TOK_A,version:got.version,body:{otherId:two.id,otherVersion:twoV,phones:[],emails:[]}}); const mid=r.json?.data?.mergeId
  got=(await call(8791,'GET','/people/'+one.id,{tok:TOK_A})).json?.data?.person; check('a merge carries the other contact’s cards across',r.status===200&&got?.otherCards?.map(c=>c.organisation).join()==='Second Co,Third Co',`${r.status} ${JSON.stringify(got?.otherCards?.map(c=>c.organisation))}`)
  r=await call(8791,'POST','/merges/'+mid+'/undo',{tok:TOK_A}); const back=(await call(8791,'GET','/people/'+two.id,{tok:TOK_A})).json?.data?.person; got=(await call(8791,'GET','/people/'+one.id,{tok:TOK_A})).json?.data?.person
  check('and undoing the merge sends them back',r.status===200&&back?.otherCards?.[0]?.organisation==='Third Co'&&got?.otherCards?.length===1,`${r.status} ${JSON.stringify([back?.otherCards,got?.otherCards])}`)
  const acct=(await call(8791,'GET','/account',{tok:TOK_A})).json?.data; check('the account says a contact may have six cards',acct?.contactCards===6,String(acct?.contactCards)) }
// Repair 1 (after the Stage 2 review): undo gives the kept contact back what the merge dropped, through the real entry.
{ const mk=async(name,phone,email)=>(await call(8791,'POST','/people',{tok:TOK_A,body:{displayName:name,noticeRef:'n',keepSeparate:true,phoneE164:phone,...(email?{email}:{})}})).json?.data
  const keep=await mk('Repair Keep','+2348005550181','repair.keep@example.test'), gone=await mk('Repair Gone','+2348005550182')
  r=await call(8791,'POST','/people/'+keep.id+'/merge',{tok:TOK_A,version:keep.version,body:{otherId:gone.id,otherVersion:gone.version,phones:[{value:'+2348005550182',main:true}],emails:[]}}); const mid=r.json?.data?.mergeId
  let got=(await call(8791,'GET','/people/'+keep.id,{tok:TOK_A})).json?.data?.person; check('a merge can leave out the kept contact’s own number and email',r.status===200&&got?.phoneE164==='+2348005550182'&&got.email==='',`${r.status} ${JSON.stringify([got?.phoneE164,got?.email])}`)
  r=await call(8791,'POST','/merges/'+mid+'/undo',{tok:TOK_A}); got=(await call(8791,'GET','/people/'+keep.id,{tok:TOK_A})).json?.data?.person
  check('and undoing it gives them back',r.status===200&&got?.phoneE164==='+2348005550181'&&got.email==='repair.keep@example.test'&&got.phones?.length===1&&got.emails?.length===1,`${r.status} ${JSON.stringify([got?.phones,got?.emails])}`) }
// Repair 3: a long earlier "met" line keeps all its words when it is edited, through the real entry.
{ const who=(await call(8791,'POST','/people',{tok:TOK_A,body:{displayName:'Long Line',noticeRef:'n',keepSeparate:true}})).json?.data
  const long='Met at the Abuja infrastructure round table where we talked for an hour about the rail concession, the port access road, the dry dock financing and who to speak to at the ministry afterwards'
  const line=(await call(8791,'POST','/events',{tok:TOK_A,body:{personId:who.id,kind:'met',happenedAt:'2026-12-10T09:00:00Z',summary:long}})).json?.data
  r=await call(8791,'PATCH','/meetings/'+line.id,{tok:TOK_A,version:line.version,body:{venue:'Transcorp Hilton'}})
  const got=(await call(8791,'GET','/people/'+who.id,{tok:TOK_A})).json?.data?.events?.find(e=>e.id===line.id)
  check('a long earlier met line keeps all its words in the note when edited',r.status===200&&got?.meeting?.note===long&&got.meeting.event===long.slice(0,160)&&got.meeting.venue==='Transcorp Hilton',`${r.status} ${JSON.stringify(got?.meeting)}`) }
// Repair 5, service batch: plain refusals where a server error used to come back, through the real entry and the real driver.
r=await call(8791,'POST','/people',{tok:TOK_A,body:{displayName:'Nul\u0000 Name',noticeRef:'n'}}); check('a NUL character in text is refused plainly (422 E00), not a server error',r.status===422&&r.json?.error?.code==='E00',`${r.status} ${r.json?.error?.code}`)
r=await call(8791,'POST','/people',{tok:TOK_A,body:{displayName:'Half \ud83d',noticeRef:'n'}}); check('half of a character pair is refused plainly (422 E00)',r.status===422&&r.json?.error?.code==='E00',`${r.status} ${r.json?.error?.code}`)
r=await call(8791,'GET','/people/%E0%A4%A',{tok:TOK_A}); check('a path that is not properly written answers 404 E14',r.status===404&&r.json?.error?.code==='E14',`${r.status} ${r.json?.error?.code}`)
r=await call(8791,'OPTIONS','/people',{origin:'https://test.cuewho.com'}); check('the test site origin is allowed',r.headers.get('access-control-allow-origin')==='https://test.cuewho.com',String(r.headers.get('access-control-allow-origin')))
r=await call(8791,'OPTIONS','/people',{origin:'https://evil.example'}); check('another origin is not',r.headers.get('access-control-allow-origin')===null)
// Release 1B: one question and one shortlist change, through the real entry under Deno.
const ask={brief:'Who can advise on retail?',helpType:'advice',rankMode:'fit',priority:-1,needs:[{label:'Retail',required:['retail'],optional:[]}],filters:{cities:'',location:'Any',exclude:'',avoid:'',focus:'',funding:false,mixedMoney:false,explain:''}}
r=await call(8791,'PATCH','/facts/'+made.json?.data?.fact?.id,{tok:TOK_A,version:made.json?.data?.fact?.version,body:{kind:'experience',searchable:true}}); check('the member confirms the detail so it can support a question',r.status===200,String(r.status)+' '+JSON.stringify(r.json?.error??''))
const qKey=randomUUID(), asked=await call(8791,'POST','/requests',{tok:TOK_A,body:ask,key:qKey}); check('a question is answered and stored',asked.status===201&&asked.json?.data?.status==='ready',String(asked.status)+' '+JSON.stringify(asked.json?.error??asked.json?.data??''))
const askedAgain=await call(8791,'POST','/requests',{tok:TOK_A,body:ask,key:qKey}); check('the same question sent twice returns the stored shortlist, not a second revision',askedAgain.status===201&&askedAgain.json?.data?.id===asked.json?.data?.id&&(await owner`select count(*)::int n from cue.requests where owner_id=${A}`)[0].n===1)
const rid=asked.json?.data?.id; r=await call(8791,'GET','/requests/'+rid,{tok:TOK_A}); const cards=r.json?.data?.cards??[]
check('the shortlist names the person whose saved detail supports it',r.status===200&&cards.length===1&&cards[0].personId===pid&&cards[0].slot===1,`${r.status} ${cards.length}`)
r=await call(8791,'PATCH','/requests/'+rid,{tok:TOK_A,key:randomUUID(),version:r.json?.data?.version,body:{saved:{[pid]:true},review:{useful:true,newValue:false},drafts:{[pid]:{whatsapp:{body:'Hi Kemi, could we talk on Friday?'}}}}}); check('a shortlist change saves (bookmark, draft, review)',r.status===200,String(r.status)+' '+JSON.stringify(r.json?.error??''))
r=await call(8791,'GET','/requests/'+rid,{tok:TOK_A}); check('and reads back',r.json?.data?.cards?.[0]?.saved===true&&r.json?.data?.cards?.[0]?.drafts?.whatsapp?.body==='Hi Kemi, could we talk on Friday?'&&r.json?.data?.review?.useful===true,JSON.stringify(r.json?.data?.review??''))
r=await call(8791,'GET','/requests/'+rid,{tok:TOK_B}); check("B asking for A's shortlist gets 404 E14",r.status===404&&r.json?.error?.code==='E14',`${r.status} ${r.json?.error?.code}`)
r=await call(8791,'GET','/requests',{tok:TOK_B}); check("B's list of questions is empty",r.status===200&&!JSON.stringify(r.json).includes('retail'),String(r.status))
r=await call(8791,'POST','/requests',{tok:TOK_A,key:randomUUID(),body:{...ask,brief:'Who do I know?',needs:[]}}); check('a question with no needs is refused and not stored',r.status===422&&(await owner`select count(*)::int n from cue.requests where owner_id=${A}`)[0].n===1,String(r.status))
// Release 1C: export once, delete one record, then delete the whole account, through the real entry under Deno on real PostgreSQL.
await owner.unsafe(`create schema if not exists auth; create table if not exists auth.users(id uuid primary key); insert into auth.users values('${A}'),('${B}') on conflict do nothing`)
r=await call(8791,'POST','/export',{tok:TOK_A_RENEWED}); check('a code entered 11 minutes ago is too old for an export, even though the token was renewed a moment ago',r.status===401&&r.json?.error?.code==='E13'&&r.json?.error?.recent===true,`${r.status} ${JSON.stringify(r.json?.error??r.json?.data)}`)
r=await call(8791,'POST','/account/erase',{tok:TOK_A_RENEWED,body:{confirm:'DELETE'}}); check('and too old to delete the account',r.status===401&&(await owner`select count(*)::int n from cue.accounts where id=${A}`)[0].n===1,String(r.status))
r=await call(8791,'GET','/people',{tok:TOK_A_RENEWED}); check('but ordinary reading carries on with that token',r.status===200,String(r.status))
let t=await call(8791,'POST','/export',{tok:TOK_A}); check('an export ticket is given to a recent sign-in',t.status===201&&!!t.json?.data?.ticket,String(t.status)+' '+JSON.stringify(t.json?.error??''))
r=await call(8791,'GET','/export/'+t.json?.data?.ticket,{tok:TOK_B}); check("B cannot redeem A's ticket (404 E14)",r.status===404&&r.json?.error?.code==='E14',`${r.status}`)
r=await call(8791,'GET','/export/'+t.json?.data?.ticket,{tok:TOK_A}); check("the ticket gives A's records, once",r.status===200&&r.json?.data?.format==='cuewho-export-1'&&r.json.data.people.some(p=>p.id===pid)&&r.json.data.questions.length===1,`${r.status}`)
r=await call(8791,'GET','/export/'+t.json?.data?.ticket,{tok:TOK_A}); check('a second use of the ticket is 404',r.status===404,String(r.status))
r=await call(8791,'POST','/erase',{tok:TOK_B,body:{kind:'person',id:pid}}); check("B deleting A's person gets 404 E14 and deletes nothing",r.status===404&&r.json?.error?.code==='E14'&&(await owner`select count(*)::int n from cue.people where id=${pid}`)[0].n===1,`${r.status}`)
const eKey=randomUUID(); const gone=await call(8791,'POST','/erase',{tok:TOK_A,key:eKey,body:{kind:'person',id:pid}})
check('A deletes the person and is given a receipt',gone.status===200&&/^[0-9A-F]{4}-[0-9A-F]{4}$/.test(gone.json?.data?.code??''),`${gone.status} ${JSON.stringify(gone.json?.error??gone.json?.data)}`)
r=await call(8791,'POST','/erase',{tok:TOK_A,key:eKey,body:{kind:'person',id:pid}}); check('the same request again returns the same receipt',r.status===200&&r.json?.data?.receipt===gone.json?.data?.receipt,`${r.status}`)
r=await call(8791,'POST','/erase',{tok:TOK_A,body:{kind:'person',id:pid}}); check('a new request for the same person is 404',r.status===404,String(r.status))
const left=(await owner`select (select count(*)::int from cue.people where id=${pid}) p,(select count(*)::int from cue.facts where person_id=${pid}) f,(select count(*)::int from cue.tasks where person_id=${pid}) t,(select count(*)::int from cue.erasures where record_id=${pid}) e,(select status from cue.requests where id=${rid}) s`)[0]
check('the person, their notes and follow-ups are gone, the shortlist that named them is out of date, and one ledger row records it',left.p===0&&left.f===0&&left.t===0&&left.e===1&&left.s==='stale',JSON.stringify(left))
r=await call(8791,'POST','/account/erase',{tok:TOK_A,body:{confirm:'delete'}}); check('deleting the account needs the word DELETE',r.status===422&&(await owner`select count(*)::int n from cue.accounts where id=${A}`)[0].n===1,String(r.status))
r=await call(8791,'POST','/account/erase',{tok:TOK_A,body:{confirm:'DELETE'}}); check('A deletes the account and is given a receipt',r.status===200&&/^[0-9A-F]{4}-[0-9A-F]{4}$/.test(r.json?.data?.code??''),`${r.status} ${JSON.stringify(r.json?.error??'')}`)
const after=(await owner`select (select count(*)::int from cue.accounts where id=${A}) a,(select count(*)::int from auth.users where id=${A}) ua,(select count(*)::int from auth.users where id=${B}) ub,(select count(*)::int from cue.requests where owner_id=${A}) q,(select count(*)::int from cue.operations where owner_id=${A}) o`)[0]
check("every row of A's is gone, with A's sign-in; B's sign-in is untouched",after.a===0&&after.ua===0&&after.ub===1&&after.q===0&&after.o===0,JSON.stringify(after))
r=await call(8791,'GET','/account',{tok:TOK_A}); check('and the deleted account reads as no account',r.status===404&&r.json?.error?.code==='E01',`${r.status} ${r.json?.error?.code}`)
const log=svc.out(); check('the log holds no names, note text, passwords or addresses',!/Kemi|supermarket|Founder|samples|retail|Friday/i.test(log)&&!log.includes(svcPw)&&!log.includes(ownerPw)&&!log.includes('postgresql://'), log.split('\n').filter(Boolean).slice(-2).join(' | ').slice(0,300))
svc.kill('SIGTERM')
// Fail closed: hand the service an owner login and it must refuse everything.
const bad=start({CUE_DB_URL:ownerUrl},8792); await up(8792)
r=await call(8792,'GET','/health'); check('given an owner login instead, even health is refused (500 E99)',r.status===500&&r.json?.error?.code==='E99',`${r.status} ${r.json?.error?.code}`)
r=await call(8792,'GET','/people',{tok:TOK_A}); check('and no data is served',r.status===500,String(r.status))
check('that refusal logs no address',!bad.out().includes('postgresql://')&&!bad.out().includes(ownerPw))
bad.kill('SIGTERM')
// No Vault entry: closed.
await owner`delete from vault.decrypted_secrets`
const none=start({},8793); await up(8793)
r=await call(8793,'GET','/health'); check('with no stored password the service stays closed',r.status===500,String(r.status))
check('and says nothing about why',!none.out().includes('postgresql://')&&!none.out().includes(ownerPw), none.out().slice(-200))
none.kill('SIGTERM')
await owner.end(); auth.close(); server.kill('SIGINT')
console.log(results.filter(Boolean).length+' of '+results.length+' passed'); process.exit(results.every(Boolean)?0:1)
