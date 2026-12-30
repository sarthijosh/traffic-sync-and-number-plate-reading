import type { AuditLogRecord, DetectionRecord, VehicleRecord } from '@/src/types/anpr';

function escapeCsvCell(value: unknown): string {
  const str = value === null || value === undefined ? '' : String(value);
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function downloadCsv(filename: string, headers: string[], rows: unknown[][]): void {
  const lines = [
    headers.map(escapeCsvCell).join(','),
    ...rows.map((r) => r.map(escapeCsvCell).join(',')),
  ];
  const blob = new Blob([lines.join('\r\n')], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export function downloadTextFile(filename: string, content: string, mime = 'text/plain;charset=utf-8'): void {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export function formatTimestamp(value: unknown): string {
  if (!value) return '—';
  let date: Date | null = null;
  if (value instanceof Date) {
    date = value;
  } else if (typeof value === 'object' && value !== null && 'toDate' in value && typeof (value as { toDate: () => Date }).toDate === 'function') {
    date = (value as { toDate: () => Date }).toDate();
  } else if (typeof value === 'string' || typeof value === 'number') {
    const parsed = new Date(value);
    if (!Number.isNaN(parsed.getTime())) date = parsed;
  }
  if (!date) return '—';
  return date.toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });
}

export function toDate(value: unknown): Date | null {
  if (!value) return null;
  if (value instanceof Date) return value;
  if (typeof value === 'object' && value !== null && 'toDate' in value && typeof (value as { toDate: () => Date }).toDate === 'function') {
    return (value as { toDate: () => Date }).toDate();
  }
  if (typeof value === 'string' || typeof value === 'number') {
    const d = new Date(value);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  return null;
}

export function exportDetectionsCsv(records: DetectionRecord[], filename = 'vahansight-detections.csv'): void {
  const headers = [
    'Detection ID',
    'Timestamp',
    'Plate Number',
    'Raw OCR',
    'Format',
    'State Code',
    'Category',
    'Direction',
    'Camera Name',
    'Track ID',
    'Vehicle Confidence',
    'OCR Confidence',
    'Validation Status',
    'Readability',
    'Operator Edited',
  ];
  const rows = records.map((r) => [
    r.id,
    formatTimestamp(r.detectedAt),
    r.plateNumber || 'UNREADABLE',
    r.rawOcrText,
    r.plateFormat,
    r.stateCode,
    r.category,
    r.direction,
    r.cameraName,
    r.trackId,
    `${Math.round(r.vehicleConfidence * 100)}%`,
    `${Math.round(r.ocrConfidence * 100)}%`,
    r.validationStatus,
    r.readability,
    r.operatorEdited ? 'Yes' : 'No',
  ]);
  downloadCsv(filename, headers, rows);
}

export function exportVehiclesCsv(records: VehicleRecord[], filename = 'vahansight-vehicles.csv'): void {
  const headers = [
    'Plate Number',
    'Format',
    'State Code',
    'Category',
    'Validation Status',
    'Visits',
    'Best Confidence',
    'Last Camera',
    'First Seen',
    'Last Seen',
    'Operator Edited',
  ];
  const rows = records.map((v) => [
    v.plateNumber,
    v.plateFormat,
    v.stateCode,
    v.category,
    v.validationStatus,
    v.visitCount,
    `${Math.round(v.bestConfidence * 100)}%`,
    v.lastCameraName,
    formatTimestamp(v.firstSeenAt),
    formatTimestamp(v.lastSeenAt),
    v.operatorEdited ? 'Yes' : 'No',
  ]);
  downloadCsv(filename, headers, rows);
}

export function exportAuditLogsCsv(logs: AuditLogRecord[], filename = 'vahansight-audit-logs.csv'): void {
  const headers = ['Log ID', 'Timestamp', 'Event Type', 'Summary', 'Target ID'];
  const rows = logs.map((l) => [l.id, formatTimestamp(l.createdAt), l.eventType, l.summary, l.targetId]);
  downloadCsv(filename, headers, rows);
}

/**
 * Triggers native browser print-to-PDF on the active printable analytics report.
 */
export function triggerPdfReportPrint(): void {
  window.print();
}
