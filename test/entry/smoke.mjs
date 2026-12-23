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
let seenKey=''
const auth=createServer((req,res)=>{ seenKey=req.headers.apikey??''; const t=(req.headers.authorization??'').replace('Bearer ','')
  const id=req.url==='/auth/v1/user'&&{'tok-A':A,'tok-B':B}[t]; res.writeHead(id?200:401,{'content-type':'application/json'}); res.end(JSON.stringify(id?{id}:{msg:'no'})) }).listen(AUTH,'127.0.0.1')
const ownerUrl=`postgresql://postgres:${ownerPw}@127.0.0.1:${PG}/postgres`
const start=(extra,port)=>{ const p=spawn(DENO,['run','--allow-net','--allow-env','--no-prompt',join(REPO,ENTRY)],
  {env:{...process.env,DENO_CERT:process.env.HOME+'/.ccr/ca-bundle.crt',DENO_SERVE_ADDRESS:`tcp:127.0.0.1:${port}`,NO_PROXY:'127.0.0.1,localhost',no_proxy:'127.0.0.1,localhost',SUPABASE_DB_URL:ownerUrl,SUPABASE_URL:`http://127.0.0.1:${AUTH}`,SUPABASE_PUBLISHABLE_KEYS:'{"default":"sb_publishable_test"}',...extra},stdio:['ignore','pipe','pipe']})
  let out=''; p.stdout.on('data',d=>out+=d); p.stderr.on('data',d=>out+=d); p.out=()=>out; return p }
const up=async port=>{ for(let i=0;i<150;i++){ try{ await fetch(`http://127.0.0.1:${port}/api/v1/health`); return true }catch{ await new Promise(r=>setTimeout(r,200)) } } return false }
const canon=v=>JSON.stringify(v,(k,x)=>x&&typeof x==='object'&&!Array.isArray(x)?Object.fromEntries(Object.entries(x).sort(([a],[b])=>a<b?-1:1)):x)
const results=[]; const check=(name,ok,detail='')=>{ results.push(ok); console.log((ok?'PASS ':'FAIL ')+name+(detail?'  '+detail:'')) }
const call=async(port,method,path,{tok,body,key=randomUUID(),origin}={})=>{ const h={}; if(tok)h.authorization='Bearer '+tok; if(origin)h.origin=origin
  if(method!=='GET'&&method!=='OPTIONS'){h['idempotency-key']=key;h['content-type']='application/json'}
  const r=await fetch(`http://127.0.0.1:${port}/api/v1${path}`,{method,headers:h,body:body?JSON.stringify(body):undefined}); let j=null; try{j=await r.json()}catch{}; return {status:r.status,json:j,headers:r.headers} }

const svc=start({},8791); const ok=await up(8791)
check('the entry file starts under Deno',ok, ok?'':svc.out().slice(-600))
check('a wrong password is refused by this database (so the Vault password is really used)',wrongPw)
let r=await call(8791,'GET','/health'); check('health is 200',r.status===200&&r.json?.data?.ok===true,String(r.status))
r=await call(8791,'GET','/account',{tok:'nope'}); check('a bad token is 401 E13',r.status===401&&r.json?.error?.code==='E13',`${r.status} ${r.json?.error?.code}`)
check('the sign-in check sent the publishable key',seenKey==='sb_publishable_test',seenKey)
r=await call(8791,'GET','/account',{tok:'tok-A'}); check('a signed-in member with no account is 404 E01',r.status===404&&r.json?.error?.code==='E01',`${r.status} ${r.json?.error?.code}`)
r=await call(8791,'POST','/account',{tok:'tok-A',body:{displayName:'Founder A',adult:true,noticeVersion:'founder-test-2026-12'}}); check('account A is created',r.status===201,String(r.status)+' '+JSON.stringify(r.json?.error??''))
r=await call(8791,'POST','/account',{tok:'tok-B',body:{displayName:'Founder B',adult:true,noticeVersion:'founder-test-2026-12'}}); check('account B is created',r.status===201,String(r.status))
const key=randomUUID(), cap={sourceKind:'typed',person:{displayName:'Kemi Ade',noticeRef:'Met in person',tie:2},task:{direction:'mine',action:'promise',summary:'Send samples',tags:['zobo'],dueOn:'2026-12-28'},fact:{body:'Buys for two supermarkets',tags:['retail']},event:{kind:'met',happenedAt:new Date(Date.now()-3600e3).toISOString(),summary:'Tasting'}}
const made=await call(8791,'POST','/capture',{tok:'tok-A',body:cap,key}); check('a capture saves (jsonb through the production driver under Deno)',made.status===201,String(made.status)+' '+JSON.stringify(made.json?.error??''))
const again=await call(8791,'POST','/capture',{tok:'tok-A',body:cap,key}); check('the same capture sent twice returns the stored receipt',again.status===201&&canon(again.json?.data)===canon(made.json?.data),String(again.status))
const pid=made.json?.data?.person?.id
const rows=await owner`select count(*)::int n from cue.people where owner_id=${A}`; check('and saved one person, not two',rows[0].n===1,String(rows[0].n))
r=await call(8791,'GET','/people/'+pid,{tok:'tok-A'}); check('A reads the person',r.status===200,String(r.status))
r=await call(8791,'GET','/people/'+pid,{tok:'tok-B'}); check("B asking for A's person gets 404 E14",r.status===404&&r.json?.error?.code==='E14',`${r.status} ${r.json?.error?.code}`)
r=await call(8791,'GET','/people',{tok:'tok-B'}); check("B's list is empty",r.status===200&&JSON.stringify(r.json?.data).includes('[]')&&!JSON.stringify(r.json).includes('Kemi'),String(r.status))
r=await call(8791,'OPTIONS','/people',{origin:'https://test.cuewho.com'}); check('the test site origin is allowed',r.headers.get('access-control-allow-origin')==='https://test.cuewho.com',String(r.headers.get('access-control-allow-origin')))
r=await call(8791,'OPTIONS','/people',{origin:'https://evil.example'}); check('another origin is not',r.headers.get('access-control-allow-origin')===null)
const log=svc.out(); check('the log holds no names, note text, passwords or addresses',!/Kemi|supermarket|Founder|samples/i.test(log)&&!log.includes(svcPw)&&!log.includes(ownerPw)&&!log.includes('postgresql://'), log.split('\n').filter(Boolean).slice(-2).join(' | ').slice(0,300))
svc.kill('SIGTERM')
// Fail closed: hand the service an owner login and it must refuse everything.
const bad=start({CUE_DB_URL:ownerUrl},8792); await up(8792)
r=await call(8792,'GET','/health'); check('given an owner login instead, even health is refused (500 E99)',r.status===500&&r.json?.error?.code==='E99',`${r.status} ${r.json?.error?.code}`)
r=await call(8792,'GET','/people',{tok:'tok-A'}); check('and no data is served',r.status===500,String(r.status))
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
