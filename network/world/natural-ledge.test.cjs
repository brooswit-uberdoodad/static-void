// A natural town's terrain and its foundation need not have the same height.
// Compile the real server move() in memory and compare every tick against
// the matching C# contact/first-person pose fixture from HandPoseCheck.
const ts=require('typescript'), fs=require('node:fs'), assert=require('node:assert/strict');
const path=require('node:path');
const m={exports:{}};
const code=ts.transpileModule(fs.readFileSync(path.join(__dirname,'walk.ts'),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020}}).outputText;
new Function('exports','module',code)(m.exports,m);
const W=m.exports;
const expected=process.argv[2] ? fs.readFileSync(process.argv[2],'utf8').split('\n').filter(x=>x.startsWith('PARITY')).map(x=>x.split(' ').slice(1)):undefined;
let tested=0;
for(const type of ['block','lip','slab']) for(const natural of [false,true]){
  const lip=type==='lip',base=10,top=15;
  const columns=(x,z)=>x<2?(natural?undefined:{base,spans:[]}):{base,spans:[{lo:type==='slab'?14.75:base,hi:top,...lip&&{lip:{faces:2,lo:top-.2,hi:top}}}]};
  // The natural ground is one cell above the wall foundation and slopes up
  // along the ledge. Legacy region columns use absolute heights as before.
  if(natural)columns.ground=(x,z)=>11+.25*z;
  let w={x:1.5-W.RADIUS-(lip?W.LIP:0),z:0,y:natural?3.3:13.3,vy:-1,crouch:false};
  const move=(mx,mz,act)=>w=W.move(w,mx,mz,act,()=>false,columns,true,.4,undefined,{ticks:60,damper:.35,wall:()=>0,jump:{up:7,out:6,push:6,grace:2}},0);
  const feet=()=>w.y+(columns(W.cellOf(w.x),W.cellOf(w.z))?0:columns.ground(w.x,w.z));
  for(let i=0;i<20;i++)move(0,0,0);
  assert(W.hanging(w.grip)&&w.vy===0&&Math.abs(feet()+W.HANG_REACH-top)<.001,type+' contact over physical edge');
  for(const phase of ['shimmy','mantle'])for(let i=0;i<30;i++){
    if(phase==='shimmy'){
      move(0,1000,0);
      assert(W.hanging(w.grip)&&w.vy===0&&Math.abs(feet()+W.HANG_REACH-top)<.001,type+' shimmy at constant physical height');
    }else move(1000,0,(i===0?W.JUMP:0)|W.HOLD);
    if(expected){
      const row=expected[tested];assert.equal(row.slice(0,4).join(' '),[type,natural?'True':'False',phase,i].join(' '));
      assert.deepEqual(row.slice(4).map(Number),[w.x,w.z,w.y,w.vy,w.grip??0],type+' '+natural+' '+phase+' '+i);
    }
    tested++;
  }
  assert(!w.grip&&w.vy===0&&Math.abs(feet()-(type==='slab'?base:top))<.001,type+' reaches real surface');
}
if(expected)assert.equal(expected.length,tested);
console.log('PASS natural terrain contact / '+tested+' movement ticks'+(expected?' match C# prediction exactly':''));
