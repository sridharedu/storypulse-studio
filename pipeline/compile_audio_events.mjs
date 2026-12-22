// Run the TypeScript solver event collector without installing another runtime.
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(path.join(root, 'engine', 'package.json'));
const { build } = require('esbuild');
const scenePath = process.argv[2];
if (!scenePath) throw new Error('Usage: node pipeline/compile_audio_events.mjs SCENE_JSON');
const scene = JSON.parse(fs.readFileSync(scenePath, 'utf8'));
const bpDir = path.join(root, 'engine/src/v31/blueprints');
const blueprints = {};
for (const file of fs.readdirSync(bpDir).filter((name) => name.endsWith('.json')).sort()) {
  const bp = JSON.parse(fs.readFileSync(path.join(bpDir, file), 'utf8'));
  blueprints[bp.blueprint_id] = bp;
}
const bundle = await build({
  entryPoints: [path.join(root, 'engine/src/v31/AudioTimeline.ts')],
  bundle: true, write: false, platform: 'node', format: 'esm', logLevel: 'silent',
});
const source = Buffer.from(bundle.outputFiles[0].contents).toString('base64');
const { compileAudioTimeline } = await import(`data:text/javascript;base64,${source}`);
process.stdout.write(JSON.stringify(compileAudioTimeline(scene, blueprints)));
