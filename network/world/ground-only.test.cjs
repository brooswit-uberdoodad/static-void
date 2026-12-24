// A retired structure keeps seed spacing and terrain, but no visible object or inhabitant.
'use strict'
const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),ts=require('typescript')
const {stage,defaults}=require('./stage.cjs')
const out=fs.mkdtempSync(path.join(os.tmpdir(),'ground-only-'));process.on('exit',()=>fs.rmSync(out,{recursive:true,force:true}))
const sample=JSON.parse(fs.readFileSync(defaults.world,'utf8'))
const retired=new Set([10,11,40,41]);const changed=JSON.parse(JSON.stringify(sample))
for(const s of changed.structures.filter(s=>retired.has(s.id))){delete s.object;delete s.objects;delete s.build;delete s.tower;delete s.spawns;s.groundOnly=s.flatten?'raw':'reserve'}
function load(dir,pack){const d=path.join(out,dir);fs.mkdirSync(d);const f=path.join(d,'World.json');fs.writeFileSync(f,JSON.stringify(pack));stage(d,{world:f});const program=ts.createProgram([d+'/src/survey.ts',d+'/src/pack.ts'],{strict:true,skipLibCheck:true,target:ts.ScriptTarget.ES2020,module:ts.ModuleKind.CommonJS,outDir:d+'/check'});assert.equal(ts.getPreEmitDiagnostics(program).length,0);program.emit();return require(d+'/check/survey.js')}
const old=load('original',sample), now=load('retired',changed), room='alpha';let count=0, gone=0
for(const seed of old.seeds)for(let cx=-2;cx<=2;cx++)for(let cz=-2;cz<=2;cz++){
 const a=old.materialize(room,seed,cx,cz),b=now.materialize(room,seed,cx,cz),x=JSON.parse(a),y=JSON.parse(b);assert.deepEqual(x.heights,y.heights,'ground unchanged');assert.ok(!y.regions.some(r=>['hedge-maze','hedge-garden'].includes(r.name)),'retired regions absent');assert.ok(!y.tiles.some(t=>[101,102,103].includes(t.id)),'retired houses absent');
 const before=old.spawnsIn(room,seed,cx,cz,a),after=now.spawnsIn(room,seed,cx,cz,b);gone+=before.filter(s=>retired.has(s.structure)).length;assert.ok(!after.some(s=>retired.has(s.structure)),'retired inhabitants absent');
 const key=room+':'+cx+':'+cz;assert.equal(now.currentPayload({roomId:room,key,payload:a},seed),b,'old resident chunks are regenerated, even with an unchanged catalog');count++;
}
const seed=old.seeds[0], player={roomId:room,x:0,z:0};
const active=old.windowFor(player).map(({key,cx,cz})=>({key,roomId:room,payload:old.materialize(room,seed,cx,cz)}));
const refreshed=now.reconcile(room,seed,[player],active,0);
assert.equal(refreshed.remove.length,active.length,'all obsolete resident chunks are evicted');assert.equal(refreshed.add.length,active.length,'replacement does not need crossing budget');
assert.ok(refreshed.add.every(c=>JSON.parse(c.payload).clearings),'new chunks carry retirement stamp');
assert.ok(gone>0,'sample contains old inhabitants');console.log(`PASS ground-only retirement: ${count} chunks, ${gone} retired spawns removed, unchanged heights and refreshed payloads`)
