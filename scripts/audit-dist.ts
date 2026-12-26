import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const FORBIDDEN_EXTENSIONS = ['.pdf', '.las', '.laz', '.e57', '.shp', '.gpkg', '.tif', '.tiff', '.env'];
const FORBIDDEN_SUBSTRINGS = [
  'research/sources/raw',
  'assets/authoring',
  'iasoskazisi@gmail.com',
  'BEGIN PRIVATE KEY',
];

function walkDir(dir: string): string[] {
  if (!fs.existsSync(dir)) return [];
  const results: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...walkDir(full));
    } else {
      results.push(full);
    }
  }
  return results;
}

const dirs = ['public', 'dist'];
const errors: string[] = [];

for (const d of dirs) {
  const files = walkDir(path.resolve(process.cwd(), d));
  for (const f of files) {
    const ext = path.extname(f).toLowerCase();
    const norm = f.replace(/\\/g, '/');
    if (FORBIDDEN_EXTENSIONS.includes(ext)) {
      errors.push(`Forbidden file extension in ${d}: ${norm}`);
    }
    if (norm.includes('research/sources/raw') || norm.includes('assets/authoring')) {
      errors.push(`Restricted raw/authoring path leaked into ${d}: ${norm}`);
    }
    if (['.js', '.html', '.css', '.json', '.txt'].includes(ext)) {
      const content = fs.readFileSync(f, 'utf-8');
      for (const s of FORBIDDEN_SUBSTRINGS) {
        if (content.includes(s)) {
          errors.push(`Forbidden string '${s}' found in ${norm}`);
        }
      }
    }
  }
}

// BUILD-02: Verify dist/index.html uses relative subpath-safe asset URLs when built with default base
const distDir = path.resolve(process.cwd(), 'dist');
const distIndex = path.join(distDir, 'index.html');
if (fs.existsSync(distIndex) && !process.env.VITE_BASE_PATH) {
  const html = fs.readFileSync(distIndex, 'utf-8');
  if (/(src|href)="\/assets\//.test(html)) {
    errors.push('BUILD-02: dist/index.html contains absolute /assets/ path instead of relative ./assets/');
  }
}

if (errors.length > 0) {
  for (const e of errors) console.error(`[AUDIT FAIL] ${e}`);
  process.exit(1);
}

// Gate G7: Generate SHA-256 build manifest for dist/
if (fs.existsSync(distDir)) {
  const files = walkDir(distDir)
    .filter((f) => path.basename(f) !== 'build-manifest.json')
    .sort()
    .map((f) => {
      const buf = fs.readFileSync(f);
      return {
        path: path.relative(distDir, f).replace(/\\/g, '/'),
        bytes: buf.length,
        sha256: crypto.createHash('sha256').update(buf).digest('hex'),
      };
    });
  const totalBytes = files.reduce((acc, item) => acc + item.bytes, 0);
  const pkg = JSON.parse(fs.readFileSync(path.resolve(process.cwd(), 'package.json'), 'utf-8'));
  const manifest = {
    project: pkg.name,
    version: pkg.version,
    generatedAt: new Date().toISOString(),
    base: process.env.VITE_BASE_PATH ?? './',
    totalBytes,
    fileCount: files.length,
    files,
  };
  fs.writeFileSync(path.join(distDir, 'build-manifest.json'), JSON.stringify(manifest, null, 2), 'utf-8');
  console.log(`Generated dist/build-manifest.json (${files.length} files, ${totalBytes.toLocaleString()} bytes uncompressed).`);
}

console.log('Distribution audit PASSED (no restricted files, raw paths, secrets, or unsafe asset paths).');
