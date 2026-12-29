interface ReportPdfData {
  title: string;
  generatedAt: string;
  scopeLabel: string;
  serviceLabel: string;
  metrics: { label: string; value: string }[];
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

export function buildReportPdfHtml(
  report: ReportPdfData,
  documentTitle = report.title
): string {
  const rows = report.metrics
    .map(
      (metric) =>
        `<tr><td dir="auto">${escapeHtml(metric.label)}</td><td dir="auto" class="value">${escapeHtml(metric.value)}</td></tr>`
    )
    .join('');

  return `<!doctype html>
    <html lang="en" dir="auto">
      <head>
        <meta charset="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1.0" />
        <title>${escapeHtml(documentTitle)}</title>
        <style>
          @page { size: auto; margin: 16mm; }
          * { box-sizing: border-box; }
          body { font-family: Helvetica, Arial, sans-serif; margin: 0; color: #18322a; }
          h1 { color: #1f6f43; margin-bottom: 4px; }
          .meta { color: #60756d; margin: 4px 0; }
          table { width: 100%; border-collapse: collapse; margin-top: 24px; }
          td { border-bottom: 1px solid #dce6e1; padding: 11px 6px; }
          .value { text-align: end; font-weight: 700; }
          @media print { body { print-color-adjust: exact; -webkit-print-color-adjust: exact; } }
        </style>
      </head>
      <body>
        <h1 dir="auto">${escapeHtml(report.title)}</h1>
        <p class="meta" dir="auto">${escapeHtml(report.scopeLabel)} · ${escapeHtml(report.serviceLabel)}</p>
        <p class="meta" dir="auto">${escapeHtml(report.generatedAt)}</p>
        <table><tbody>${rows}</tbody></table>
      </body>
    </html>`;
}

export function buildReportPdfFilename(generatedAt: string): string {
  const date = new Date(generatedAt);
  if (!Number.isFinite(date.getTime())) {
    throw new Error('Invalid report generation date');
  }

  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Africa/Cairo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(date);
  const part = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((item) => item.type === type)?.value ?? '';

  return `report-${part('year')}-${part('month')}-${part('day')}_${part('hour')}-${part('minute')}-${part('second')}-${String(date.getMilliseconds()).padStart(3, '0')}.pdf`;
}
