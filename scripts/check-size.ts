import { readFileSync } from 'node:fs';

// gzip size budgets in bytes
const budgets: Array<[string, number]> = [
  ['dist/index.js', 7936],
  ['dist/index.cjs', 8448],
  ['dist/react.js', 4096],
  ['dist/react.cjs', 5120],
  ['dist/svelte.js', 4096],
  ['dist/svelte.cjs', 5120],
  ['dist/ferry.global.js', 8192],
  ['dist/testing.js', 1536],
  ['dist/testing.cjs', 1536],
  ['dist/tables.js', 4096],
  ['dist/tables.cjs', 4608],
  ['dist/typed.js', 3072],
  ['dist/typed.cjs', 3584],
  ['dist/media.js', 3584],
  ['dist/media.cjs', 4096],
  ['dist/snapshots.js', 4096],
  ['dist/snapshots.cjs', 4608],
];

let failed = false;
for (const [file, limit] of budgets) {
  const gz = Bun.gzipSync(readFileSync(file)).length;
  const ok = gz <= limit;
  console.log(`${ok ? '✅' : '❌'} ${file}: ${gz} B gzipped (limit ${limit} B)`);
  if (!ok) failed = true;
}
if (failed) process.exit(1);
