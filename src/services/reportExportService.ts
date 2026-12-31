import { Platform } from 'react-native';
import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import * as FileSystem from 'expo-file-system/legacy';
import {
  buildReportPdfFilename,
  buildReportPdfHtml,
  buildTransactionsPdfHtml,
  TransactionsPdfReport,
} from '../domain/reportPdf';
export { verifyLedgerBalance, verifyReportTotals } from '../domain/reportVerification';

export interface ReportExportMetric {
  label: string;
  value: string;
}

export interface ReportExportData {
  title: string;
  generatedAt: string;
  scopeLabel: string;
  serviceLabel: string;
  metrics: ReportExportMetric[];
}

function printHtmlInBrowser(html: string, title: string): void {
  const frame = document.createElement('iframe');
  frame.setAttribute('aria-hidden', 'true');
  frame.title = title;
  frame.style.position = 'fixed';
  frame.style.top = '0';
  frame.style.left = '0';
  frame.style.width = '100vw';
  frame.style.height = '100vh';
  frame.style.border = '0';
  frame.style.opacity = '0';
  frame.style.pointerEvents = 'none';
  frame.style.zIndex = '-1';
  document.body.appendChild(frame);

  const printDocument = frame.contentDocument;
  const printWindow = frame.contentWindow;
  if (!printDocument || !printWindow) {
    frame.remove();
    throw new Error('Could not initialize the browser PDF print view');
  }

  let cleanupTimeout: number | undefined;
  const cleanup = () => {
    if (cleanupTimeout !== undefined) window.clearTimeout(cleanupTimeout);
    frame.remove();
  };
  printWindow.addEventListener('afterprint', cleanup, { once: true });
  cleanupTimeout = window.setTimeout(cleanup, 60_000);
  try {
    printDocument.open();
    printDocument.write(html);
    printDocument.close();
    printWindow.focus();
    printWindow.print();
  } catch (error) {
    cleanup();
    throw error;
  }
}

function escapeCsv(value: string): string {
  if (/[",\r\n]/.test(value)) {
    return `"${value.replace(/"/g, '""')}"`;
  }
  return value;
}

export async function exportCsvReport(report: ReportExportData): Promise<string> {
  const header = ['Report', 'Scope', 'Service', 'Generated At'];
  const metadata = [report.title, report.scopeLabel, report.serviceLabel, report.generatedAt];
  const metricHeader = ['Metric', 'Value'];
  const csv = [
    header.map(escapeCsv).join(','),
    metadata.map(escapeCsv).join(','),
    '',
    metricHeader.map(escapeCsv).join(','),
    ...report.metrics.map((metric) =>
      [escapeCsv(metric.label), escapeCsv(metric.value)].join(',')
    ),
  ].join('\r\n');

  if (Platform.OS === 'web') {
    const blob = new Blob(['\uFEFF', csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `report-${Date.now()}.csv`;
    anchor.click();
    URL.revokeObjectURL(url);
    return anchor.download;
  }

  if (!FileSystem.cacheDirectory) {
    throw new Error('No writable cache directory is available');
  }
  const uri = `${FileSystem.cacheDirectory}report-${Date.now()}.csv`;
  await FileSystem.writeAsStringAsync(uri, `\uFEFF${csv}`, {
    encoding: FileSystem.EncodingType.UTF8,
  });
  if (!(await Sharing.isAvailableAsync())) {
    throw new Error('Sharing is not available on this device');
  }
  await Sharing.shareAsync(uri, {
    mimeType: 'text/csv',
    dialogTitle: report.title,
    UTI: 'public.comma-separated-text',
  });
  return uri;
}

export async function exportPdfReport(report: ReportExportData): Promise<string | null> {
  const filename = buildReportPdfFilename(report.generatedAt);
  const html = buildReportPdfHtml(report, filename);
  if (Platform.OS === 'web') {
    printHtmlInBrowser(html, report.title);
    return null;
  }

  if (!(await Sharing.isAvailableAsync())) {
    throw new Error('Sharing is not available on this device');
  }
  if (!FileSystem.cacheDirectory) {
    throw new Error('No writable cache directory is available');
  }
  const { uri } = await Print.printToFileAsync({ html });
  const namedUri = `${FileSystem.cacheDirectory}${filename}`;
  await FileSystem.copyAsync({ from: uri, to: namedUri });
  await Sharing.shareAsync(namedUri, {
    mimeType: 'application/pdf',
    dialogTitle: report.title,
    UTI: 'com.adobe.pdf',
  });
  return namedUri;
}

export async function saveTransactionsPdfReport(report: TransactionsPdfReport): Promise<string> {
  if (Platform.OS === 'web') {
    throw new Error('A verified PDF file cannot be saved from the browser print dialog');
  }
  if (!FileSystem.documentDirectory) {
    throw new Error('No persistent document directory is available');
  }

  const html = buildTransactionsPdfHtml(report);
  const { uri } = await Print.printToFileAsync({ html });
  const filename = `transactions-${Date.now()}.pdf`;
  const savedUri = `${FileSystem.documentDirectory}${filename}`;
  await FileSystem.copyAsync({ from: uri, to: savedUri });

  const fileInfo = await FileSystem.getInfoAsync(savedUri);
  if (!fileInfo.exists || fileInfo.isDirectory || !('size' in fileInfo) || fileInfo.size <= 0) {
    throw new Error('The generated PDF was not saved as a readable file');
  }
  return savedUri;
}

export async function exportTransactionsPdfReport(report: TransactionsPdfReport): Promise<string | null> {
  const html = buildTransactionsPdfHtml(report);
  if (Platform.OS === 'web') {
    printHtmlInBrowser(html, report.title);
    return null;
  }
  if (!(await Sharing.isAvailableAsync())) {
    throw new Error('Sharing is not available on this device');
  }
  const savedUri = await saveTransactionsPdfReport(report);
  await Sharing.shareAsync(savedUri, {
    mimeType: 'application/pdf',
    dialogTitle: report.title,
    UTI: 'com.adobe.pdf',
  });
  return savedUri;
}
