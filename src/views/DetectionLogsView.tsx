import { useMemo, useState } from 'react';
import { Download, Search } from 'lucide-react';
import { PlateDisplay, StatusText } from '@/src/components/PlateBadge';
import { exportAuditLogsCsv, exportDetectionsCsv, formatTimestamp } from '@/src/lib/exportUtils';
import type { AuditLogRecord, CameraRecord, DetectionRecord, VehicleCategory } from '@/src/types/anpr';

interface DetectionLogsViewProps {
  detections: DetectionRecord[];
  auditLogs: AuditLogRecord[];
  cameras: CameraRecord[];
  onInspectDetection: (d: DetectionRecord) => void;
}

export function DetectionLogsView({
  detections,
  auditLogs,
  cameras,
  onInspectDetection,
}: DetectionLogsViewProps) {
  const [tab, setTab] = useState<'detections' | 'audit'>('detections');
  const [queryText, setQueryText] = useState('');
  const [camFilter, setCamFilter] = useState('all');
  const [catFilter, setCatFilter] = useState<'All' | VehicleCategory>('All');

  const filteredDetections = useMemo(() => {
    const q = queryText.trim().toLowerCase();
    return detections.filter((d) => {
      if (camFilter !== 'all' && d.cameraId !== camFilter) return false;
      if (catFilter !== 'All' && d.category !== catFilter) return false;
      if (
        q &&
        !d.plateNumber.toLowerCase().includes(q) &&
        !d.rawOcrText.toLowerCase().includes(q) &&
        !d.cameraName.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [detections, camFilter, catFilter, queryText]);

  const filteredAudit = useMemo(() => {
    const q = queryText.trim().toLowerCase();
    return auditLogs.filter((l) => {
      if (!q) return true;
      return l.summary.toLowerCase().includes(q) || l.eventType.toLowerCase().includes(q);
    });
  }, [auditLogs, queryText]);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1 p-1 bg-[#11161D] border border-[#242E3A] rounded-lg">
          <button
            onClick={() => setTab('detections')}
            className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer ${
              tab === 'detections' ? 'bg-[#1C2430] text-[#F59E0B]' : 'text-[#8B98A8] hover:text-[#E6EDF3]'
            }`}
          >
            Detection Events ({detections.length})
          </button>
          <button
            onClick={() => setTab('audit')}
            className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer ${
              tab === 'audit' ? 'bg-[#1C2430] text-[#F59E0B]' : 'text-[#8B98A8] hover:text-[#E6EDF3]'
            }`}
          >
            Audit Trail ({auditLogs.length})
          </button>
        </div>

        <button
          onClick={() =>
            tab === 'detections'
              ? exportDetectionsCsv(filteredDetections)
              : exportAuditLogsCsv(filteredAudit)
          }
          disabled={tab === 'detections' ? filteredDetections.length === 0 : filteredAudit.length === 0}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium border border-[#242E3A] text-[#E6EDF3] rounded-lg hover:bg-[#161C24] disabled:opacity-40 cursor-pointer"
        >
          <Download className="w-3.5 h-3.5" />
          Export CSV
        </button>
      </div>

      {/* Filters */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative flex-1 min-w-[220px] max-w-sm">
          <Search className="w-4 h-4 text-[#647182] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            value={queryText}
            onChange={(e) => setQueryText(e.target.value)}
            placeholder={tab === 'detections' ? 'Filter by plate, OCR, or camera' : 'Search audit events'}
            className="w-full bg-[#11161D] border border-[#242E3A] rounded-lg pl-9 pr-3 py-2 text-xs text-[#E6EDF3] placeholder:text-[#647182] focus:outline-none focus:border-[#38BDF8]"
          />
        </div>
        {tab === 'detections' && (
          <>
            <select
              value={camFilter}
              onChange={(e) => setCamFilter(e.target.value)}
              className="bg-[#11161D] border border-[#242E3A] rounded-lg px-3 py-2 text-xs text-[#E6EDF3]"
            >
              <option value="all">All cameras</option>
              {cameras.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.cameraCode} · {c.name}
                </option>
              ))}
            </select>
            <select
              value={catFilter}
              onChange={(e) => setCatFilter(e.target.value as typeof catFilter)}
              className="bg-[#11161D] border border-[#242E3A] rounded-lg px-3 py-2 text-xs text-[#E6EDF3]"
            >
              <option value="All">All categories</option>
              <option value="Car">Car</option>
              <option value="Motorcycle">Motorcycle</option>
              <option value="Bus">Bus</option>
              <option value="Truck">Truck</option>
              <option value="Auto-Rickshaw">Auto-Rickshaw</option>
              <option value="Other">Other</option>
            </select>
          </>
        )}
      </div>

      {/* Table */}
      <div className="bg-[#11161D] border border-[#242E3A] rounded-xl overflow-hidden">
        {tab === 'detections' ? (
          filteredDetections.length === 0 ? (
            <div className="p-10 text-center text-sm text-[#8B98A8]">No detection records found.</div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-sm">
                <thead>
                  <tr className="border-b border-[#242E3A] text-xs font-medium text-[#647182]">
                    <th className="py-2.5 px-5">Timestamp</th>
                    <th className="py-2.5 px-4">Plate</th>
                    <th className="py-2.5 px-4">Raw OCR</th>
                    <th className="py-2.5 px-4">Category</th>
                    <th className="py-2.5 px-4">Camera</th>
                    <th className="py-2.5 px-4">Dir</th>
                    <th className="py-2.5 px-4 text-right">OCR Conf</th>
                    <th className="py-2.5 px-5">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#242E3A]">
                  {filteredDetections.map((d) => (
                    <tr
                      key={d.id}
                      onClick={() => onInspectDetection(d)}
                      className="hover:bg-[#161C24] transition-colors cursor-pointer"
                    >
                      <td className="py-2.5 px-5 font-mono tabular-nums text-xs text-[#647182] whitespace-nowrap">
                        {formatTimestamp(d.detectedAt)}
                      </td>
                      <td className="py-2.5 px-4">
                        <PlateDisplay plateNumber={d.plateNumber} plateFormat={d.plateFormat} compact />
                      </td>
                      <td className="py-2.5 px-4 font-mono text-xs text-[#8B98A8]">{d.rawOcrText || '—'}</td>
                      <td className="py-2.5 px-4 text-[#E6EDF3] whitespace-nowrap">{d.category}</td>
                      <td className="py-2.5 px-4 text-[#8B98A8] whitespace-nowrap">{d.cameraName}</td>
                      <td className="py-2.5 px-4 text-[#8B98A8] capitalize">{d.direction}</td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums text-[#E6EDF3]">
                        {Math.round(d.ocrConfidence * 100)}%
                      </td>
                      <td className="py-2.5 px-5 whitespace-nowrap">
                        <StatusText status={d.validationStatus} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )
        ) : filteredAudit.length === 0 ? (
          <div className="p-10 text-center text-sm text-[#8B98A8]">No audit log entries recorded yet.</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="border-b border-[#242E3A] text-xs font-medium text-[#647182]">
                  <th className="py-2.5 px-5">Timestamp</th>
                  <th className="py-2.5 px-4">Event</th>
                  <th className="py-2.5 px-4">Summary</th>
                  <th className="py-2.5 px-5 text-right">Target</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#242E3A]">
                {filteredAudit.map((l) => (
                  <tr key={l.id}>
                    <td className="py-2.5 px-5 font-mono tabular-nums text-xs text-[#647182] whitespace-nowrap">
                      {formatTimestamp(l.createdAt)}
                    </td>
                    <td className="py-2.5 px-4 font-mono text-xs text-[#38BDF8] whitespace-nowrap">
                      {l.eventType}
                    </td>
                    <td className="py-2.5 px-4 text-[#E6EDF3] text-xs">{l.summary}</td>
                    <td className="py-2.5 px-5 text-right font-mono text-[11px] text-[#647182] whitespace-nowrap">
                      {l.targetId}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
