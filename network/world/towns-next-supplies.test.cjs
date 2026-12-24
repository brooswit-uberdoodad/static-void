// A real worker plans for the known next work without placing or paying it.
'use strict';
const assert=require('node:assert/strict'), homes=require('./fixtures/homes.cjs');
const g=homes({gather:true,change:p=>{p.towns.start={gold:9000,wood:9000,stone:300,food:300,metal:300,built:2,workers:3};p.towns.raid.first=3600}}),w=g.open('alpha'),{db}=w;
const {packBlocks}=require(g.out+'/check/masonry.js'),{blockOf}=require(g.out+'/check/towns.js');
w.until('initial open work with a next material plan',30,()=>w.works('ember').some(o=>!o.finished)&&!!w.sites[0].plan.works[w.town('ember').next]);
const town=w.town('ember'),here=w.sites[0],work=w.works('ember').find(o=>!o.finished),next=w.api.inside?require(g.out+'/check/survey.js').raisedAt(here,town.next):undefined;
assert(next?.cubes.length&&next.cubes.some(c=>blockOf(g.towns,town.index,c.id).stone>0),'next actual plan needs stone');
for(const t of ['folk','town'])for(const r of [...db[t].iter()])db[t].key.update({...r,nextAt:w.clock+9_000_000_000n});
const [worker,mate,...others]=w.people('ember','worker');assert(worker&&mate,'two workers');
const site=db.townSite.key.find(work.key), x=(site.minX+site.maxX)>>1,z=(site.minZ+site.maxZ)>>1,y=here.site.base, b={id:701,x,y,z,turns:0},price=blockOf(g.towns,town.index,b.id);assert(price.wood>0&&!price.stone);
w.lose(()=>{db.townPlan.key.update({...db.townPlan.key.find(work.key),blocks:packBlocks([b]),full:price.hits.toString(36)});for(const r of [...db.townBlocks.iter()])if(r.work===work.key)db.townBlocks.key.delete(r.key);db.townBlocks.insert({key:work.key+'/0',roomId:'alpha',work:work.key,section:0,state:'0'});db.townSite.key.update({...site,sections:1});db.townWork.key.update({...db.townWork.key.find(work.key),total:1,missing:1,hurt:0,finished:false,stamp:work.stamp+1n});});
for(const f of others)db.folk.key.update({...db.folk.key.find(f.key),job:'',at:'',wood:0,gold:0});
db.folk.key.update({...db.folk.key.find(mate.key),job:'block',at:work.key+'#0@'+(x-2)+','+z+','+y});
const s=[...db.townStock.iter()].find(r=>r.town===town.key&&r.resource==='stone');assert(s);db.townStock.key.update({...s,amount:0,war:0});
const p=db.npcBody.key.find(worker.key);db.npcBody.key.update({...p,x:x+2,z,y,vy:0,crouch:false,grip:0,downUntil:0n,readyAt:0n}); db.route.key.delete(worker.key);db.folk.key.update({...db.folk.key.find(worker.key),job:'',at:'',leg:0,tries:0,shun:'',wood:0,gold:0,nextAt:w.clock});
const old=()=>db.townWork.key.find(work.key), planCount=db.townPlan.count();w.until('stone assignment for next real work',10,()=>{const f=db.folk.key.find(worker.key);if(f.job!=='deposit')return false;const [x,z]=f.at.split('@')[0].split(',').map(Number);return here.deposits.some(d=>d.x===x&&d.z===z&&g.towns.deposits[d.kind].resource==='stone')},w.books);
assert.equal(old().missing,1,'current claimed block untouched');assert.equal(db.townPlan.count(),planCount,'next work still unopened');assert.equal(w.town('ember').next,town.next);assert.equal(w.stores('ember').stone,0,'no phantom resource or spend');
console.log('PASS real worker gathers stone for unopened next plan, no phantom stock, purchase, duplicate claim, or higher placement');
