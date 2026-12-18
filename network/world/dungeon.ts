// TypeScript port of Packages/com.brooswit.staticvoid/Runtime/SeededDungeonGenerator.cs.
// The world server generates dungeon floors itself, so no build step runs the
// C# generator. dungeon-parity.test.mjs checks both produce identical grids.

export type Dungeon = {seed:number, rows:string[]};

// Same xorshift32 sequence and scaling as the C# XorShift struct.
function xorshift(seed:number) {
  let state = (seed >>> 0) === 0 ? 0x9E3779B9 : seed >>> 0;
  return (exclusiveMax:number) => {
    state = (state ^ (state << 13)) >>> 0;
    state = (state ^ (state >>> 17)) >>> 0;
    state = (state ^ (state << 5)) >>> 0;
    return Math.trunc((state / 4294967295) * exclusiveMax) % exclusiveMax;
  };
}

export function generate(seed:number, width:number, height:number, roomCount:number):Dungeon {
  if (!Number.isInteger(seed) || seed < 0 || width < 3 || height < 3 || roomCount < 1)
    throw RangeError('Invalid dungeon parameters');
  const walkable = new Array<boolean>(width * height).fill(false);
  const next = xorshift(seed);
  const centers:{x:number,y:number}[] = [];
  const carve = (from:{x:number,y:number}, to:{x:number,y:number}) => {
    let {x, y} = from;
    while (x !== to.x) { walkable[y * width + x] = true; x += Math.sign(to.x - x); }
    while (y !== to.y) { walkable[y * width + x] = true; y += Math.sign(to.y - y); }
    walkable[y * width + x] = true;
  };
  for (let i = 0; i < roomCount; i++) {
    let roomWidth = 3 + next(Math.max(1, Math.min(6, width - 2)));
    let roomHeight = 3 + next(Math.max(1, Math.min(6, height - 2)));
    const x = 1 + next(Math.max(1, width - roomWidth - 1));
    const y = 1 + next(Math.max(1, height - roomHeight - 1));
    roomWidth = Math.min(roomWidth, width - x - 1);
    roomHeight = Math.min(roomHeight, height - y - 1);
    for (let yy = y; yy < y + roomHeight; yy++)
      for (let xx = x; xx < x + roomWidth; xx++) walkable[yy * width + xx] = true;
    const center = {x: x + Math.trunc(roomWidth / 2), y: y + Math.trunc(roomHeight / 2)};
    if (centers.length > 0) carve(centers[centers.length - 1], center);
    centers.push(center);
  }
  const rows:string[] = [];
  for (let y = 0; y < height; y++) {
    let row = '';
    for (let x = 0; x < width; x++) row += walkable[y * width + x] ? '.' : '#';
    rows.push(row);
  }
  return {seed, rows};
}
