// Bundles the extension into dist/ with esbuild.
// MV3 content scripts cannot be ES modules, so content and options are IIFE
// bundles; the service worker is an ES module.
import { build, context } from 'esbuild';
import { cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const dist = path.join(root, 'dist');
const watch = process.argv.includes('--watch');
const pkg = JSON.parse(await readFile(path.join(root, 'package.json'), 'utf8'));

const common = {
  bundle: true,
  target: 'chrome116',
  logLevel: 'info',
  legalComments: 'none',
  minify: false,
  sourcemap: false,
  define: { 'process.env.NODE_ENV': '"production"' },
};

const configs = [
  { ...common, entryPoints: { background: 'src/background/index.ts' }, format: 'esm', outdir: dist },
  { ...common, entryPoints: { content: 'src/content/index.ts', options: 'src/options/options.ts' }, format: 'iife', outdir: dist },
];

async function copyStatic() {
  await mkdir(dist, { recursive: true });
  const manifest = JSON.parse(await readFile(path.join(root, 'src/manifest.json'), 'utf8'));
  manifest.version = pkg.version;
  await writeFile(path.join(dist, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
  await cp(path.join(root, 'src/options/options.html'), path.join(dist, 'options.html'));
  await cp(path.join(root, 'src/options/options.css'), path.join(dist, 'options.css'));
  await cp(path.join(root, 'public/icons'), path.join(dist, 'icons'), { recursive: true });
  await cp(path.join(root, 'LICENSE'), path.join(dist, 'LICENSE'));
}

await rm(dist, { recursive: true, force: true });
await copyStatic();
if (watch) {
  for (const c of configs) await (await context(c)).watch();
  console.log('Watching for changes…');
} else {
  await Promise.all(configs.map((c) => build(c)));
  console.log(`Built First Posted ${pkg.version} into dist/`);
}
