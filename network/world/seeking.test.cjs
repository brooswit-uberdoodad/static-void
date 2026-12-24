'use strict'
const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), ts = require('typescript')
const loaded = {exports:{}}
new Function('exports','module',ts.transpileModule(fs.readFileSync(path.join(__dirname,'seeking.ts'),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020}}).outputText)(loaded.exports,loaded)
const {some,atMost,finish}=loaded.exports
let expensive=0
function* paced(){for(let n=0;n<3;n++){yield -3000;expensive++}return 'ready'}
const p=paced(); assert.equal(some(p,12000),undefined); assert.equal(expensive,0)
for(let n=1;n<3;n++){assert.equal(some(p,12000),undefined);assert.equal(expensive,n)}
assert.deepEqual(some(p,12000),{value:'ready'}); assert.equal(expensive,3)
expensive=0;assert.equal(finish(atMost(paced(),6000)),undefined);assert.equal(expensive,1,'absolute cost exhausts bounded search')
expensive=0;assert.equal(finish(atMost(paced(),9001)),'ready');assert.equal(expensive,3)
function* regular(){yield 50;yield 50;return 3} assert.deepEqual(some(regular(),101),{value:3})
console.log('PASS expensive search slices yield even at founding budget, absolute costs count, regular searches unchanged')
