export type CompatibilityStatus = 'passed' | 'failed' | 'skipped';

export interface BrowserCompatibilityResult {
  browser: string;
  operation: string;
  status: CompatibilityStatus;
  durationMs?: number;
}

export interface BrowserCompatibilityReport {
  summary: { total: number; passed: number; failed: number; skipped: number };
  results: BrowserCompatibilityResult[];
  generationError?: string;
}

type JsonObject = Record<string, unknown>;

const asObject = (value: unknown): JsonObject | undefined =>
  value && typeof value === 'object' && !Array.isArray(value) ? (value as JsonObject) : undefined;

const asArray = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);

const asString = (value: unknown): string | undefined =>
  typeof value === 'string' && value.length ? value : undefined;

const finalStatus = (test: JsonObject): { status: CompatibilityStatus; durationMs?: number } => {
  const results = asArray(test.results)
    .map(asObject)
    .filter((result): result is JsonObject => !!result);
  const last = results.at(-1);
  const rawStatus = asString(last?.status) ?? asString(test.status);
  const status: CompatibilityStatus =
    rawStatus === 'passed' || rawStatus === 'expected'
      ? 'passed'
      : rawStatus === 'skipped'
        ? 'skipped'
        : 'failed';
  const durationMs = typeof last?.duration === 'number' ? last.duration : undefined;
  return { status, ...(durationMs === undefined ? {} : { durationMs }) };
};

/** Build browser results from Playwright's JSON reporter output. */
export const buildCompatibilityReport = (input: unknown): BrowserCompatibilityReport => {
  const root = asObject(input);
  const results: BrowserCompatibilityResult[] = [];
  if (!Array.isArray(root?.suites)) {
    return {
      summary: { total: 0, passed: 0, failed: 0, skipped: 0 },
      results,
      generationError: 'Playwright JSON input has no suites array',
    };
  }

  const visitSuite = (suiteValue: unknown, parentTitles: string[] = []): void => {
    const suite = asObject(suiteValue);
    if (!suite) return;
    const suiteTitle = asString(suite.title);
    const titles =
      suiteTitle && !suiteTitle.endsWith('.pw.ts') ? [...parentTitles, suiteTitle] : parentTitles;

    for (const specValue of asArray(suite.specs)) {
      const spec = asObject(specValue);
      if (!spec) continue;
      const specTitle = asString(spec.title);
      if (!specTitle) continue;
      const operation = [...titles, specTitle].join(' › ');
      for (const testValue of asArray(spec.tests)) {
        const test = asObject(testValue);
        if (!test) continue;
        const browser = asString(test.projectName) ?? asString(test.projectId) ?? 'unknown';
        results.push({ browser, operation, ...finalStatus(test) });
      }
    }

    for (const child of asArray(suite.suites)) visitSuite(child, titles);
  };

  for (const suite of asArray(root?.suites)) visitSuite(suite);
  results.sort(
    (left, right) =>
      left.browser.localeCompare(right.browser) || left.operation.localeCompare(right.operation),
  );
  const summary = {
    total: results.length,
    passed: results.filter((result) => result.status === 'passed').length,
    failed: results.filter((result) => result.status === 'failed').length,
    skipped: results.filter((result) => result.status === 'skipped').length,
  };
  return { summary, results };
};

/** Render a compact Markdown view for the downloadable CI artifact. */
export const renderCompatibilityReportMarkdown = (report: BrowserCompatibilityReport): string => {
  const lines = [
    '# Clipboard browser compatibility report',
    '',
    'Generated from Playwright JSON reporter output.',
    '',
    `Passed: ${report.summary.passed} · Failed: ${report.summary.failed} · Skipped: ${report.summary.skipped}`,
    '',
    '| Browser | Operation | Result |',
    '| --- | --- | --- |',
  ];
  for (const result of report.results) {
    const operation = result.operation.replaceAll('|', '\\|').replaceAll('\n', ' ');
    lines.push(`| ${result.browser} | ${operation} | ${result.status} |`);
  }
  if (report.generationError) {
    lines.push('', `Report input error: ${report.generationError.replaceAll('\n', ' ')}`);
  }
  return `${lines.join('\n')}\n`;
};
