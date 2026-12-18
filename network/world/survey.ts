// Opt-in game content. No settings, positions or recipes supplied by clients.
import { PerlinTerrain, heights } from './terrain';
import { catalog, hash } from './catalog';
import { type Rule, plan, transform } from './structures';
import { layouts } from './layouts';

export const size = 32;
export const maxPlayers = 4;
export const radius = 1;
export const joinBudget = 9;
export const crossingBudget = 3;
const house: Rule = {id:11, radius:2};
const rules: Rule[] = [
  {id:10, radius:6, oneIn:2, minHeight:-1, maxSlope:.42, children:[
    {rule:house,x:-3,z:-3}, {rule:house,x:3,z:-3,turns:1}, {rule:house,x:0,z:3,turns:2}
  ]},
  {id:20, radius:1, minHeight:-.5},
  {id:21, radius:1, maxSlope:.35},
  {id:30, radius:3, oneIn:2, maxHeight:-1},
  {id:40, radius:7, oneIn:2}
];
const fields = {
  alpha: {seed:351, field:new PerlinTerrain(351,6,24)},
  beta: {seed:783, field:new PerlinTerrain(783,6,24)}
};
export function world(id:string) {
  if (id !== 'alpha' && id !== 'beta') throw Error('Unknown survey');
  return fields[id];
}

export type Position = {roomId:string, x:number, z:number};
export function windowFor(p:Position) {
  const rows = [];
  const x = Math.floor(p.x / size), z = Math.floor(p.z / size);
  for (let cz=z-radius; cz<=z+radius; ++cz)
    for (let cx=x-radius; cx<=x+radius; ++cx)
      rows.push({key:p.roomId+':'+cx+':'+cz,cx,cz});
  return rows;
}

type Tile = {id:number,x:number,z:number,turns:number};
const definitions = new Map(catalog.definitions.map(d=>[d.id,d]));
if (catalog.format!==2 || definitions.size!==catalog.definitions.length) throw Error('Invalid catalog');

// Resolve neighbouring owners as well: a building or dungeon floor belongs
// to its *cell's* chunk on the wire, even when the root anchor lies outside.
// One tile per cell: clients reject a chunk with two. A rendered child may sit
// on its rendered parent's cell, so the first tile emitted keeps the cell.
// plan() lists every parent before its children, so the parent wins.
export function materialize(roomId:string, cx:number, cz:number) {
  const {seed,field} = world(roomId);
  const tiles:Tile[] = [];
  const taken = new Set<string>();
  function emit(id:number, x:number, z:number, turns:number) {
    if (Math.floor(x/size)!==cx || Math.floor(z/size)!==cz) return;
    if (!definitions.has(id)) throw Error('Unknown tile');
    if (taken.has(x+','+z)) return;
    taken.add(x+','+z);
    tiles.push({id,x,z,turns});
  }
  for (let i=cx-1; i<=cx+1; i++) for (let j=cz-1; j<=cz+1; j++) {
    for (const p of plan(seed,field,i,j,size,rules,3,24)) {
      if (p.id===10) continue; // Towns are containers, not visible objects.
      if (p.id===40) {
        const rows=layouts[(p.seed>>>0)%layouts.length];
        for(let v=0;v<rows.length;v++) for(let u=0;u<rows[v].length;u++) {
          if(rows[v][u]!=='.') continue;
          const cell=transform(p,u-7,v-7);
          emit(40,cell.x,cell.z,p.turns);
        }
      } else {
        emit(p.id===11 ? 101+(p.seed>>>0)%3 : p.id,p.x,p.z,p.turns);
      }
    }
  }
  return JSON.stringify({format:catalog.format,catalog:hash,roomId,cx,cz,
    heights:heights(field,cx,cz,size),tiles});
}

export function tilesOf(payload:string):Tile[] {
  const chunk=JSON.parse(payload) as {format:number,catalog:string,tiles:Tile[]};
  if(chunk.format!==catalog.format || chunk.catalog!==hash) throw Error('Collision contract mismatch');
  return chunk.tiles;
}

export function blocked(payload:string,x:number,z:number) {
  return solid(tilesOf(payload),x,z);
}

export function solid(tiles:Tile[],x:number,z:number) {
  return tiles.some(p=>{
    const d=definitions.get(p.id)!;
    const rotated=(p.turns&1)!==0;
    return d.solidHeight>0 && Math.abs(x-p.x)<=(rotated?d.halfZ:d.halfX)
      && Math.abs(z-p.z)<=(rotated?d.halfX:d.halfZ);
  });
}

export type Chunk = {key:string,roomId:string,payload:string};
export function reconcile(roomId:string, players:Iterable<Position>, current:Iterable<Chunk>, budget:number) {
  const wanted = new Map<string,{cx:number,cz:number}>();
  for (const player of players) if (player.roomId===roomId)
    for (const c of windowFor(player)) wanted.set(c.key,c);
  const remove:string[] = [];
  for (const c of current)
    if (c.roomId===roomId && !wanted.delete(c.key)) remove.push(c.key);
  if (wanted.size > budget) throw Error('Generation budget exceeded');
  const add:Chunk[] = [];
  for (const [key,{cx,cz}] of wanted)
    add.push({key,roomId,payload:materialize(roomId,cx,cz)});
  return {remove,add};
}
