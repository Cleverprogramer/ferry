import { mkdir, readFile, writeFile } from 'node:fs/promises';
import {
  buildCompatibilityReport,
  renderCompatibilityReportMarkdown,
} from './compatibility-report';

const outputDir = 'test-results';
const reportPath = `${outputDir}/compatibility-report.json`;
const markdownPath = `${outputDir}/compatibility-report.md`;
let report;

try {
  const raw = JSON.parse(await readFile(`${outputDir}/playwright-results.json`, 'utf8')) as unknown;
  report = buildCompatibilityReport(raw);
} catch (error) {
  report = {
    ...buildCompatibilityReport({ suites: [] }),
    generationError: error instanceof Error ? error.message : String(error),
  };
}

await mkdir(outputDir, { recursive: true });
await writeFile(reportPath, `${JSON.stringify(report, null, 2)}\n`);
await writeFile(markdownPath, renderCompatibilityReportMarkdown(report));
console.log(`Wrote ${report.summary.total} browser results to ${reportPath} and ${markdownPath}`);
if (report.generationError) process.exitCode = 1;
