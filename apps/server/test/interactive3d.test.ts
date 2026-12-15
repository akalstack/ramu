import { build } from 'esbuild'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { servedDocument, servedFiles } from '../src/interactive/folders'
import { previewInteractive, interactiveBrowserPath } from '../src/interactive/preview'
import { forAgent } from '../src/interactive/tools'
import { withoutAssetBytes } from '@ramu/shared/interactive'

const browserInstalled = !!(await interactiveBrowserPath())

/** The smallest GLB three can draw: one triangle facing the camera. */
function triangleGlb(): Buffer {
  const positions = Buffer.alloc(36)
  ;[-1, -1, 0, 1, -1, 0, 0, 1, 0].forEach((value, index) => positions.writeFloatLE(value, index * 4))
  const json = Buffer.from(
    JSON.stringify({
      asset: { version: '2.0' },
      scene: 0,
      scenes: [{ nodes: [0] }],
      nodes: [{ mesh: 0 }],
      meshes: [{ primitives: [{ attributes: { POSITION: 0 } }] }],
      buffers: [{ byteLength: 36 }],
      bufferViews: [{ buffer: 0, byteLength: 36 }],
      accessors: [{ bufferView: 0, componentType: 5126, count: 3, type: 'VEC3', min: [-1, -1, 0], max: [1, 1, 0] }],
    }).padEnd(Math.ceil(JSON.stringify({}).length / 4) * 4),
  )
  const padded = Buffer.concat([json, Buffer.alloc((4 - (json.length % 4)) % 4, 0x20)])
  const chunk = (type: string, data: Buffer) => {
    const head = Buffer.alloc(8)
    head.writeUInt32LE(data.length, 0)
    head.write(type, 4, 'ascii')
    return Buffer.concat([head, data])
  }
  const body = Buffer.concat([chunk('JSON', padded), chunk('BIN\0', positions)])
  const header = Buffer.alloc(12)
  header.write('glTF', 0, 'ascii')
  header.writeUInt32LE(2, 4)
  header.writeUInt32LE(12 + body.length, 8)
  return Buffer.concat([header, body])
}

/**
 * A game folder as a thread leaves it: its sources, a model, and the build its own esbuild run wrote to dist/. The
 * script names the model by its path, as a bundler writes an imported file's URL.
 */
async function sceneFolder(draw: boolean): Promise<string> {
  const folder = mkdtempSync(join(tmpdir(), 'ramu-scene-'))
  mkdirSync(join(folder, 'src'))
  mkdirSync(join(folder, 'dist', 'models'), { recursive: true })
  writeFileSync(join(folder, 'package.json'), JSON.stringify({ scripts: { build: 'esbuild src/main.js --bundle' } }))
  writeFileSync(
    join(folder, 'src', 'main.js'),
    `import * as THREE from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
const triangle = '/models/triangle.glb'
const host = document.getElementById('game')
const renderer = new THREE.WebGLRenderer()
renderer.setSize(300, 300)
host.appendChild(renderer.domElement)
const scene = new THREE.Scene()
const camera = new THREE.PerspectiveCamera(50, 1, 0.1, 100)
camera.position.z = 4
new GLTFLoader().loadAsync(triangle).then((gltf) => {
  gltf.scene.traverse((node) => { if (node.isMesh) node.material = new THREE.MeshBasicMaterial({ color: 0xff3366, side: THREE.DoubleSide }) })
  ${draw ? 'scene.add(gltf.scene)' : ''}
  renderer.setAnimationLoop(() => renderer.render(scene, camera))
})`,
  )
  writeFileSync(join(folder, 'dist', 'models', 'triangle.glb'), triangleGlb())
  writeFileSync(
    join(folder, 'dist', 'index.html'),
    '<div id="game" style="height:300px"></div><script type="module" src="/main.js"></script>',
  )
  await build({
    entryPoints: [join(folder, 'src', 'main.js')],
    bundle: true,
    format: 'esm',
    outfile: join(folder, 'dist', 'main.js'),
    nodePaths: [join(import.meta.dirname, '..', '..', '..', 'node_modules')],
    logLevel: 'silent',
  })
  return folder
}

describe('Pages with 3D assets', () => {
  it('carries a model once, in place of its path, and lists it without bytes for devices and agents', async () => {
    const files = await servedFiles(await sceneFolder(true))
    const model = files.find((file) => file.path === 'models/triangle.glb')!
    expect(model.content).toBe(triangleGlb().toString('base64'))
    const html = servedDocument(files)
    expect(html.split(model.content)).toHaveLength(2)
    expect(html).not.toContain('/models/triangle.glb')
    const document = { reference: { built: true } as never, html, preview: '', files }
    expect(withoutAssetBytes(document).files?.find((file) => file.path === model.path)).toEqual({
      path: 'models/triangle.glb',
      encoding: 'base64',
      content: '',
      size: triangleGlb().length,
    })
    expect(JSON.stringify(forAgent(document))).not.toContain(model.content)
  }, 30_000)

  it.skipIf(!browserInstalled)(
    'draws a model loaded from its asset offline, and fails a 3D canvas that stays one color',
    { timeout: 60_000, retry: 2 },
    async () => {
      const drawn = await previewInteractive(servedDocument(await servedFiles(await sceneFolder(true))), [])
      expect(drawn.errors).toEqual([])
      const blank = await previewInteractive(servedDocument(await servedFiles(await sceneFolder(false))), [])
      expect(blank.errors.join(' ')).toContain('stayed one color')
    },
  )
})
