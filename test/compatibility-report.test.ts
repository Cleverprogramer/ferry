import { describe, expect, it } from 'bun:test';
import {
  buildCompatibilityReport,
  renderCompatibilityReportMarkdown,
} from '../scripts/compatibility-report';

describe('browser compatibility report', () => {
  it('derives browser, operation and final status from Playwright JSON results', () => {
    const report = buildCompatibilityReport({
      suites: [
        {
          title: 'cross-browser.pw.ts',
          specs: [
            {
              title: 'copy text through the clipboard',
              tests: [
                {
                  projectName: 'chromium',
                  results: [
                    { status: 'failed', duration: 10 },
                    { status: 'passed', duration: 20 },
                  ],
                },
                { projectName: 'firefox', results: [{ status: 'failed', duration: 30 }] },
              ],
            },
          ],
          suites: [
            {
              title: 'clipboard reads',
              specs: [
                {
                  title: 'read a text item',
                  tests: [{ projectName: 'webkit', results: [{ status: 'skipped', duration: 0 }] }],
                },
              ],
            },
          ],
        },
      ],
    });

    expect(report.summary).toEqual({ total: 3, passed: 1, failed: 1, skipped: 1 });
    expect(report.results).toEqual([
      {
        browser: 'chromium',
        operation: 'copy text through the clipboard',
        status: 'passed',
        durationMs: 20,
      },
      {
        browser: 'firefox',
        operation: 'copy text through the clipboard',
        status: 'failed',
        durationMs: 30,
      },
      {
        browser: 'webkit',
        operation: 'clipboard reads › read a text item',
        status: 'skipped',
        durationMs: 0,
      },
    ]);
  });

  it('renders a downloadable Markdown table from the generated results', () => {
    const report = buildCompatibilityReport({
      suites: [
        {
          title: 'compat.pw.ts',
          specs: [
            {
              title: 'read | write',
              tests: [{ projectName: 'chromium', results: [{ status: 'passed', duration: 5 }] }],
            },
          ],
        },
      ],
    });
    const markdown = renderCompatibilityReportMarkdown(report);
    expect(markdown).toContain('| Browser | Operation | Result |');
    expect(markdown).toContain('| chromium | read \\| write | passed |');
    expect(markdown).toContain('Passed: 1 · Failed: 0 · Skipped: 0');
  });

  it('marks malformed reporter input in the generated artifact', () => {
    const report = buildCompatibilityReport({ tests: [] });
    expect(report.summary.total).toBe(0);
    expect(report.generationError).toContain('suites array');
    expect(renderCompatibilityReportMarkdown(report)).toContain('Report input error:');
  });
});
