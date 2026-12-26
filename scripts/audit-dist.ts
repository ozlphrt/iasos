import fs from 'node:fs';
import path from 'node:path';

const FORBIDDEN_EXTENSIONS = ['.pdf', '.las', '.laz', '.e57', '.shp', '.gpkg', '.tif', '.tiff', '.env'];
const FORBIDDEN_SUBSTRINGS = ['research/sources/raw', 'assets/authoring', 'iasoskazisi@gmail.com', 'BEGIN PRIVATE KEY'];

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

if (errors.length > 0) {
  for (const e of errors) console.error(`[AUDIT FAIL] ${e}`);
  process.exit(1);
}

console.log('Distribution audit PASSED (no restricted files, raw paths, or secrets in public/ or dist/).');
