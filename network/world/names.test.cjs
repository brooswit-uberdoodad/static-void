// SpacetimeDB codegen names each table and view type by its PascalCase name, so
// a row type with the same name breaks binding generation ("name X is used for
// multiple types"). build.sh stays the real gate; this catches it without the SDK.
const fs = require('fs');
const path = require('path');
const source = fs.readFileSync(path.join(__dirname, 'index.ts'), 'utf8');
const pascal = name => name.split('_').map(part => part[0].toUpperCase() + part.slice(1)).join('');
const generated = new Map();
for (const [, name] of source.matchAll(/(?:table|db\.view)\(\{\s*name\s*:\s*'([a-z0-9_]+)'/g))
  generated.set(pascal(name), name);
const rows = [...source.matchAll(/t\.row\(\s*'([A-Za-z0-9_]+)'/g)].map(match => match[1]);
const problems = [];
for (const row of rows)
  if (generated.has(row)) problems.push(`row type ${row} clashes with the type generated for '${generated.get(row)}'`);
for (const row of new Set(rows))
  if (rows.filter(other => other === row).length > 1) problems.push(`row type ${row} is declared twice`);
if (generated.size < 2 || rows.length < 2) problems.push('found no tables, views or row types to check');
if (problems.length) { console.error(problems.join('\n')); process.exit(1); }
console.log(`PASS ${rows.length} view row types don't clash with ${generated.size} generated table and view types`);
