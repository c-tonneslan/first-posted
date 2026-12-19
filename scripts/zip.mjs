// Zips dist/ into first-posted-v<version>.zip for a GitHub Release or the Chrome Web Store.
// Uses the system `zip` (present on macOS and GitHub's Ubuntu runners).
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, rmSync } from 'node:fs';

const { version } = JSON.parse(readFileSync('package.json', 'utf8'));
const manifest = JSON.parse(readFileSync('dist/manifest.json', 'utf8'));
if (manifest.version !== version) {
  console.error(`dist/manifest.json is ${manifest.version} but package.json is ${version}. Run npm run build.`);
  process.exit(1);
}
const out = `first-posted-v${version}.zip`;
if (existsSync(out)) rmSync(out);
execFileSync('zip', ['-r', '-X', `../${out}`, '.'], { cwd: 'dist', stdio: 'inherit' });
console.log(`Wrote ${out}`);
