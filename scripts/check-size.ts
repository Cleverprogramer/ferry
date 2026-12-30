import { readFileSync } from 'node:fs';

// gzip size budgets in bytes
const budgets: Array<[string, number]> = [
  ['dist/index.js', 6144],
  ['dist/index.cjs', 6656],
  ['dist/react.js', 4096],
  ['dist/react.cjs', 5120],
  ['dist/svelte.js', 4096],
  ['dist/svelte.cjs', 5120],
  ['dist/ferry.global.js', 6656],
  ['dist/testing.js', 1536],
  ['dist/testing.cjs', 1536],
  ['dist/tables.js', 4096],
  ['dist/tables.cjs', 4608],
  ['dist/typed.js', 3072],
  ['dist/typed.cjs', 3584],
  ['dist/media.js', 3584],
  ['dist/media.cjs', 4096],
];

let failed = false;
for (const [file, limit] of budgets) {
  const gz = Bun.gzipSync(readFileSync(file)).length;
  const ok = gz <= limit;
  console.log(`${ok ? '✅' : '❌'} ${file}: ${gz} B gzipped (limit ${limit} B)`);
  if (!ok) failed = true;
}
if (failed) process.exit(1);
