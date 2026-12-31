import { AppLanguage } from './types';

interface ReportPdfData {
  title: string;
  generatedAt: string;
  scopeLabel: string;
  serviceLabel: string;
  metrics: { label: string; value: string }[];
}

export interface TransactionsPdfReport {
  language: AppLanguage;
  title: string;
  generatedAt: string;
  scopeLabel: string;
  columns: {
    transactionId: string;
    customerName: string;
    type: string;
    amount: string;
    account: string;
    date: string;
    time: string;
    status: string;
    notes: string;
  };
  totals: {
    transactionCount: number;
    deposits: string;
    withdrawals: string;
  };
  totalLabels: {
    transactionCount: string;
    deposits: string;
    withdrawals: string;
  };
  rows: {
    transactionId: string;
    customerName: string;
    type: string;
    amount: string;
    account: string;
    date: string;
    time: string;
    status: string;
    notes: string;
  }[];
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

export function buildTransactionsPdfHtml(
  report: TransactionsPdfReport,
  documentTitle = report.title
): string {
  const isArabic = report.language === 'ar';
  const direction = isArabic ? 'rtl' : 'ltr';
  const headers = Object.values(report.columns)
    .map((column) => `<th scope="col">${escapeHtml(column)}</th>`)
    .join('');
  const rows = report.rows.length
    ? report.rows
        .map(
          (row) => `<tr>
            <td class="transaction-id" dir="ltr">${escapeHtml(row.transactionId)}</td>
            <td>${escapeHtml(row.customerName)}</td>
            <td>${escapeHtml(row.type)}</td>
            <td class="number" dir="ltr">${escapeHtml(row.amount)}</td>
            <td>${escapeHtml(row.account)}</td>
            <td>${escapeHtml(row.date)}</td>
            <td>${escapeHtml(row.time)}</td>
            <td>${escapeHtml(row.status)}</td>
            <td>${escapeHtml(row.notes)}</td>
          </tr>`
        )
        .join('')
    : `<tr><td class="empty" colspan="9">—</td></tr>`;

  return `<!doctype html>
    <html lang="${report.language}" dir="${direction}">
      <head>
        <meta charset="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1.0" />
        <title>${escapeHtml(documentTitle)}</title>
        <style>
          @page {
            size: A4 landscape;
            margin: 12mm 9mm 16mm;
            @bottom-center {
              content: "${isArabic ? 'صفحة' : 'Page'} " counter(page);
              color: #60756d;
              font: 9pt Arial, sans-serif;
            }
          }
          * { box-sizing: border-box; }
          body {
            color: #18322a;
            font-family: ${isArabic ? 'Arial, "Noto Naskh Arabic", sans-serif' : 'Arial, sans-serif'};
            font-size: 9pt;
            margin: 0;
            direction: ${direction};
          }
          h1 { color: #1f6f43; font-size: 20pt; margin: 0 0 4px; }
          .meta { color: #60756d; margin: 3px 0; }
          .totals { display: flex; gap: 8px; margin: 12px 0 16px; }
          .total {
            border: 1px solid #dce6e1;
            border-inline-start: 3px solid #1f6f43;
            border-radius: 4px;
            flex: 1;
            padding: 8px 10px;
          }
          .total-label { color: #60756d; display: block; font-size: 8pt; }
          .total-value { color: #18322a; display: block; font-size: 12pt; font-weight: 700; margin-top: 3px; }
          table { border-collapse: collapse; table-layout: fixed; width: 100%; }
          thead { display: table-header-group; }
          tr { break-inside: avoid; page-break-inside: avoid; }
          th, td {
            border: 1px solid #dce6e1;
            overflow-wrap: anywhere;
            padding: 6px 5px;
            text-align: start;
            vertical-align: top;
          }
          th { background: #edf5f0; color: #18322a; font-size: 8pt; }
          td { font-size: 7.5pt; }
          th:nth-child(1) { width: 17%; }
          th:nth-child(2) { width: 13%; }
          th:nth-child(3) { width: 10%; }
          th:nth-child(4) { width: 9%; }
          th:nth-child(5) { width: 13%; }
          th:nth-child(6), th:nth-child(7) { width: 8%; }
          th:nth-child(8) { width: 10%; }
          th:nth-child(9) { width: 12%; }
          .transaction-id, .number { direction: ltr; text-align: left; }
          .empty { color: #60756d; text-align: center; }
          @media print {
            body { print-color-adjust: exact; -webkit-print-color-adjust: exact; }
          }
        </style>
      </head>
      <body>
        <h1>${escapeHtml(report.title)}</h1>
        <p class="meta">${escapeHtml(report.scopeLabel)}</p>
        <p class="meta" dir="auto">${escapeHtml(report.generatedAt)}</p>
        <section class="totals">
          <div class="total"><span class="total-label">${escapeHtml(report.totalLabels.transactionCount)}</span><span class="total-value" dir="ltr">${report.totals.transactionCount}</span></div>
          <div class="total"><span class="total-label">${escapeHtml(report.totalLabels.deposits)}</span><span class="total-value">${escapeHtml(report.totals.deposits)}</span></div>
          <div class="total"><span class="total-label">${escapeHtml(report.totalLabels.withdrawals)}</span><span class="total-value">${escapeHtml(report.totals.withdrawals)}</span></div>
        </section>
        <table>
          <thead><tr>${headers}</tr></thead>
          <tbody>${rows}</tbody>
        </table>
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
