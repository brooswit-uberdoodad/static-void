import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { join, dirname, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const sdkRoot = process.env.STATIC_VOID_SDK_ROOT ?? join(root, 'network/hosted/node_modules')
const sdk = join(sdkRoot, 'spacetimedb')
for (const [pkg,version] of [['spacetimedb','2.8.3'],['typescript','5.6.3']])
  if(JSON.parse(await readFile(join(sdkRoot,pkg,'package.json'))).version!==version) throw Error('Dependency mismatch')
const out = process.argv[2]
const objective = process.argv[3] === '--private-lan-objective'
const guarded = objective || process.argv[3] === '--private-lan-topology'
if (!out || process.argv.length !== (guarded ? 5 : 3))
  throw new Error('usage: node tools/build-network-overlay.mjs <output-dir> [--private-lan-topology|--private-lan-objective REVIEWED_CLIENT_FINGERPRINT]')
if (!existsSync(join(sdk, 'dist/index.browser.mjs'))) throw new Error(`pinned SDK not found: ${sdk}`)

const scratch = await mkdtemp('/tmp/static-void-network-overlay-')
try {
  const source = join(scratch, 'src/client')
  await mkdir(source, { recursive: true })
  for (const name of ['action_intent_reducer.ts', 'entity_in_my_room_table.ts', 'index.ts', 'join_room_reducer.ts', 'move_intent_reducer.ts', 'players_in_my_room_table.ts', 'room_table.ts', 'types.ts'])
    await cp(join(root, 'network/client', name), join(source, name))
  await cp(join(root, 'network/client/unity-bridge-adapter.ts'), join(source, 'unity-bridge-adapter.ts'))
  if (guarded) {
    const {bindClient} = await import('../packaging/lan/lan-topology.mjs')
    bindClient(source, process.argv[4], objective)
  }
  await writeFile(join(scratch, 'tsconfig.json'), JSON.stringify({
    compilerOptions: { target: 'ES2020', module: 'ES2020', moduleResolution: 'bundler', skipLibCheck: true, outDir: 'out', rootDir: 'src' },
    include: ['src/**/*.ts'],
  }, null, 2))
  await mkdir(join(scratch, 'node_modules'), { recursive: true })
  await cp(sdk, join(scratch, 'node_modules/spacetimedb'), { recursive: true })
  const tsc = join(sdkRoot, 'typescript/bin/tsc')
  const compile = spawnSync(process.execPath, [tsc, '--project', join(scratch, 'tsconfig.json')], { encoding: 'utf8' })
  if (compile.status !== 0) throw new Error(`TypeScript overlay compile failed:\n${compile.stdout}${compile.stderr}`)

  await mkdir(out)
  await cp(join(scratch, 'out/client'), join(out, 'network/client'), { recursive: true })
  const files = ['index.browser.mjs']
  await mkdir(join(out, 'vendor/spacetimedb-2.8.3'), { recursive: true })
  await cp(join(sdk, 'dist/index.browser.mjs'), join(out, 'vendor/spacetimedb-2.8.3/index.browser.mjs'))
  const base64 = await readFile(join(sdkRoot, 'base64-js/index.js'), 'utf8')
  await writeFile(join(out, 'vendor/spacetimedb-2.8.3/base64-js.mjs'), base64.replace(/^'use strict'\n\n/, '').replace(/^exports\.(byteLength|toByteArray|fromByteArray) = .*\n/gm, '') + '\nexport { byteLength, toByteArray, fromByteArray };\n')
  const stable = await readFile(join(sdkRoot, 'safe-stable-stringify/index.js'), 'utf8')
  await writeFile(join(out, 'vendor/spacetimedb-2.8.3/safe-stable-stringify.mjs'), stable.replace(/^'use strict'\n\n/, '').replace(/\/\/ @ts-expect-error[^\n]*\nexports\.(stringify|configure) = .*\n/g, '').replace(/module\.exports = stringify\n/, '') + '\nexport { stringify, configure };\nexport default stringify;\n')
  const sdkModule = join(out, 'vendor/spacetimedb-2.8.3/index.browser.mjs')
  let sdkText = await readFile(sdkModule, 'utf8')
  sdkText = sdkText.replaceAll("from 'base64-js'", "from './base64-js.mjs'").replaceAll("from 'safe-stable-stringify'", "from './safe-stable-stringify.mjs'")
  await writeFile(sdkModule, sdkText)

  const clientDir = join(out, 'network/client')
  for (const name of await (await import('node:fs/promises')).readdir(clientDir)) {
    if (!name.endsWith('.js')) continue
    const file = join(clientDir, name)
    let text = await readFile(file, 'utf8')
    text = text.replaceAll('from "spacetimedb"', 'from "../../vendor/spacetimedb-2.8.3/index.browser.mjs"').replaceAll("from 'spacetimedb'", "from '../../vendor/spacetimedb-2.8.3/index.browser.mjs'")
    text = text.replaceAll(/from (['"])(\.\/[^'"]+?)(\1)/g, (_m, q, path) => `from ${q}${path.endsWith('.js') ? path : `${path}.js`}${q}`)
    await writeFile(file, text)
  }
  await writeFile(join(out, 'StaticVoidNetworkLoader.mjs'), `import { installStaticVoidSpacetimeBridge } from './network/client/unity-bridge-adapter.js';\nexport function install() { installStaticVoidSpacetimeBridge(window); }\ninstall();\n`)
  const sdkSha256 = createHash('sha256').update(await readFile(sdkModule)).digest('hex')
  await writeFile(join(out, 'StaticVoidNetworkOverlay.json'), JSON.stringify({ sdk: 'spacetimedb@2.8.3', sdkModuleSha256: sdkSha256, generatedClient: 'network/client/index.js', loader: 'StaticVoidNetworkLoader.mjs', files }, null, 2) + '\n')
  console.log(`Static Void network overlay built: ${out}`)
} finally {
  await rm(scratch, { recursive: true, force: true })
}
