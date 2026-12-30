import { useMemo, useState } from 'react';
import { Download, Save, Trash2 } from 'lucide-react';
import { purgeOldDetections, saveSettings } from '@/src/lib/firestoreRepo';
import { downloadTextFile, formatTimestamp } from '@/src/lib/exportUtils';
import { loadZoneConfig } from '@/src/lib/geometry';
import type {
  CameraRecord,
  DetectionRecord,
  EvalCaseRecord,
  PreprocessMode,
  SystemSettingsRecord,
  VehicleRecord,
  WatchlistEntry,
} from '@/src/types/anpr';

interface SettingsViewProps {
  uid: string;
  settings: Omit<SystemSettingsRecord, 'ownerId' | 'updatedAt'>;
  evalCases: EvalCaseRecord[];
  cameras: CameraRecord[];
  vehicles: VehicleRecord[];
  detections: DetectionRecord[];
  watchlist: WatchlistEntry[];
  onSettingsSaved: (next: Omit<SystemSettingsRecord, 'ownerId' | 'updatedAt'>) => void;
  onDataPurged: () => void;
}

export function SettingsView({
  uid,
  settings,
  evalCases,
  cameras,
  vehicles,
  detections,
  watchlist,
  onSettingsSaved,
  onDataPurged,
}: SettingsViewProps) {
  const [form, setForm] = useState(settings);
  const [saving, setSaving] = useState(false);
  const [purging, setPurging] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const evalSummary = useMemo(() => {
    const n = evalCases.length;
    if (n === 0) return null;
    const exactMatches = evalCases.filter((e) => e.exactMatch).length;
    const catMatches = evalCases.filter((e) => e.categoryMatch).length;
    const tp = exactMatches;
    const fp = evalCases.filter((e) => e.predictedPlate.length > 0 && !e.exactMatch).length;
    const fn = evalCases.filter((e) => e.groundTruthPlate.length > 0 && e.predictedPlate.length === 0).length;
    const precision = tp + fp > 0 ? tp / (tp + fp) : 0;
    const recall = tp + fn > 0 ? tp / (tp + fn) : 0;
    const f1 = precision + recall > 0 ? (2 * precision * recall) / (precision + recall) : 0;
    const avgLatency = Math.round(evalCases.reduce((s, e) => s + e.latencyMs, 0) / n);
    const estFps = avgLatency > 0 ? (1000 / avgLatency).toFixed(2) : '—';
    return {
      n,
      exactPct: ((exactMatches / n) * 100).toFixed(1),
      catPct: ((catMatches / n) * 100).toFixed(1),
      precision: (precision * 100).toFixed(1),
      recall: (recall * 100).toFixed(1),
      f1: (f1 * 100).toFixed(1),
      avgLatency,
      estFps,
    };
  }, [evalCases]);

  const handleSave = async () => {
    setSaving(true);
    setMessage(null);
    setErrorMsg(null);
    try {
      await saveSettings(uid, form);
      onSettingsSaved(form);
      setMessage('System thresholds and retention policy saved to Firestore.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to save settings.');
    } finally {
      setSaving(false);
    }
  };

  const handlePurge = async () => {
    setPurging(true);
    setMessage(null);
    setErrorMsg(null);
    try {
      const removed = await purgeOldDetections(uid, form.retentionDays);
      setMessage(`Retention cleanup completed. Removed ${removed} detection records older than ${form.retentionDays} days.`);
      onDataPurged();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Retention purge failed.');
    } finally {
      setPurging(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* Pipeline thresholds */}
        <div className="xl:col-span-7 bg-[#11161D] border border-[#242E3A] rounded-xl p-6 space-y-5">
          <div>
            <h2 className="text-sm font-semibold text-[#E6EDF3]">Detection, OCR & Deduplication Policy</h2>
            <p className="text-xs text-[#647182] mt-0.5">
              Changes apply immediately to webcam and uploaded video scans in Live Monitor.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="flex justify-between text-xs text-[#8B98A8] mb-1.5">
                <span>Detection Confidence</span>
                <span className="font-mono tabular-nums text-[#E6EDF3]">{Math.round(form.detectionThreshold * 100)}%</span>
              </label>
              <input
                type="range"
                min={0.2}
                max={0.9}
                step={0.05}
                value={form.detectionThreshold}
                onChange={(e) => setForm({ ...form, detectionThreshold: Number(e.target.value) })}
                className="w-full accent-[#F59E0B]"
              />
            </div>

            <div>
              <label className="flex justify-between text-xs text-[#8B98A8] mb-1.5">
                <span>OCR Verification Threshold</span>
                <span className="font-mono tabular-nums text-[#E6EDF3]">{Math.round(form.ocrThreshold * 100)}%</span>
              </label>
              <input
                type="range"
                min={0.25}
                max={0.95}
                step={0.05}
                value={form.ocrThreshold}
                onChange={(e) => setForm({ ...form, ocrThreshold: Number(e.target.value) })}
                className="w-full accent-[#F59E0B]"
              />
            </div>

            <div>
              <label className="block text-xs text-[#8B98A8] mb-1.5">Duplicate Cooldown (seconds)</label>
              <input
                type="number"
                min={5}
                max={3600}
                value={form.duplicateCooldownSec}
                onChange={(e) => setForm({ ...form, duplicateCooldownSec: Number(e.target.value) })}
                className="w-full bg-[#0B0F14] border border-[#242E3A] rounded-lg px-3 py-2 text-xs font-mono tabular-nums text-[#E6EDF3]"
              />
            </div>

            <div>
              <label className="block text-xs text-[#8B98A8] mb-1.5">Auto-Scan Interval (seconds)</label>
              <input
                type="number"
                min={1}
                max={30}
                step={0.5}
                value={form.frameSkipIntervalSec}
                onChange={(e) => setForm({ ...form, frameSkipIntervalSec: Number(e.target.value) })}
                className="w-full bg-[#0B0F14] border border-[#242E3A] rounded-lg px-3 py-2 text-xs font-mono tabular-nums text-[#E6EDF3]"
              />
            </div>

            <div>
              <label className="block text-xs text-[#8B98A8] mb-1.5">Processing Resolution Width</label>
              <select
                value={form.processingWidth}
                onChange={(e) => setForm({ ...form, processingWidth: Number(e.target.value) })}
                className="w-full bg-[#0B0F14] border border-[#242E3A] rounded-lg px-3 py-2 text-xs text-[#E6EDF3]"
              >
                <option value={640}>640 px (Faster)</option>
                <option value={960}>960 px (Balanced)</option>
                <option value={1280}>1280 px (Higher OCR detail)</option>
              </select>
            </div>

            <div>
              <label className="block text-xs text-[#8B98A8] mb-1.5">Default Preprocessing Stage</label>
              <select
                value={form.defaultPreprocessMode}
                onChange={(e) => setForm({ ...form, defaultPreprocessMode: e.target.value as PreprocessMode })}
                className="w-full bg-[#0B0F14] border border-[#242E3A] rounded-lg px-3 py-2 text-xs text-[#E6EDF3]"
              >
                <option value="original">Original Crop</option>
                <option value="denoise">Noise Reduction</option>
                <option value="grayscale">Grayscale + Contrast</option>
                <option value="adaptive">Adaptive Threshold</option>
                <option value="sharpened">Sharpened</option>
              </select>
            </div>
          </div>

          <label className="flex items-center gap-2.5 text-xs text-[#E6EDF3] cursor-pointer pt-1">
            <input
              type="checkbox"
              checked={form.saveUnverifiedPlates}
              onChange={(e) => setForm({ ...form, saveUnverifiedPlates: e.target.checked })}
              className="accent-[#F59E0B] w-4 h-4"
            />
            Retain low-confidence or unreadable plate detections for manual operator review
          </label>

          {message && <p className="text-xs text-[#22C55E]">{message}</p>}
          {errorMsg && <p className="text-xs text-[#FCA5A5]">{errorMsg}</p>}

          <div className="pt-2">
            <button
              onClick={() => void handleSave()}
              disabled={saving}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold bg-[#F59E0B] text-[#0B0F14] rounded-lg hover:bg-[#D97706] disabled:opacity-60 cursor-pointer"
            >
              <Save className="w-3.5 h-3.5" />
              {saving ? 'Saving...' : 'Save Settings'}
            </button>
          </div>
        </div>

        {/* Data retention policy */}
        <div className="xl:col-span-5 bg-[#11161D] border border-[#242E3A] rounded-xl p-6 space-y-4">
          <div>
            <h2 className="text-sm font-semibold text-[#E6EDF3]">Data Retention & Privacy</h2>
            <p className="text-xs text-[#647182] mt-0.5 leading-relaxed">
              Automatically purge detection records and locally cached plate crops older than the configured retention window.
            </p>
          </div>

          <div>
            <label className="block text-xs text-[#8B98A8] mb-1.5">Retention Period (days)</label>
            <input
              type="number"
              min={1}
              max={365}
              value={form.retentionDays}
              onChange={(e) => setForm({ ...form, retentionDays: Number(e.target.value) })}
              className="w-full bg-[#0B0F14] border border-[#242E3A] rounded-lg px-3 py-2 text-xs font-mono tabular-nums text-[#E6EDF3]"
            />
          </div>

          <button
            onClick={() => void handlePurge()}
            disabled={purging}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium border border-[#EF4444]/40 text-[#FCA5A5] rounded-lg hover:bg-[#EF4444]/10 disabled:opacity-50 cursor-pointer"
          >
            <Trash2 className="w-3.5 h-3.5" />
            {purging ? 'Purging...' : `Run Retention Cleanup (>${form.retentionDays}d)`}
          </button>

          <p className="text-[11px] text-[#647182] leading-relaxed border-t border-[#242E3A] pt-3">
            Ensure deployment complies with local privacy regulations and authorized CCTV access. All cleanup actions are logged in the immutable Audit Trail.
          </p>

          {/* Edge Config & Full Backup Portability */}
          <div className="border-t border-[#242E3A] pt-4 space-y-2.5">
            <h3 className="text-xs font-semibold text-[#E6EDF3]">Edge Deployment & Backup Exports</h3>
            <p className="text-[11px] text-[#647182]">
              Export your live camera zones, thresholds, and watchlist as <code className="font-mono text-[#E6EDF3]">edge_config.json</code> for the Python YOLOv8 + FastAPI pipeline, or save a full JSON backup.
            </p>
            <div className="flex flex-wrap gap-2">
              <button
                onClick={() => {
                  const edgeConfig = {
                    exportedAt: new Date().toISOString(),
                    thresholds: {
                      detectionThreshold: form.detectionThreshold,
                      ocrThreshold: form.ocrThreshold,
                      duplicateCooldownSec: form.duplicateCooldownSec,
                      frameSkipIntervalSec: form.frameSkipIntervalSec,
                      processingWidth: form.processingWidth,
                      defaultPreprocessMode: form.defaultPreprocessMode,
                    },
                    cameras: cameras.map((c) => {
                      const z = loadZoneConfig(c.id, c.entryLineY, c.directionMode);
                      return {
                        id: c.id,
                        code: c.cameraCode,
                        name: c.name,
                        location: c.location,
                        sourceType: c.sourceType,
                        entryLineY: z.entryLineY,
                        exitLineY: z.exitLineY,
                        dualLineEnabled: z.dualLineEnabled,
                        directionMode: z.directionMode,
                        roiEnabled: z.roiEnabled,
                        roiPolygon: z.roiPolygon,
                      };
                    }),
                    watchlist: watchlist.map((w) => ({
                      plate: w.normalizedPlate,
                      listType: w.listType,
                      label: w.label,
                      reason: w.reason,
                      alertEnabled: w.alertEnabled,
                    })),
                  };
                  downloadTextFile('edge_config.json', JSON.stringify(edgeConfig, null, 2), 'application/json');
                }}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium bg-[#1C2430] border border-[#324052] text-[#E6EDF3] rounded-lg hover:bg-[#242E3A] cursor-pointer"
              >
                <Download className="w-3.5 h-3.5 text-[#38BDF8]" />
                Export edge_config.json
              </button>

              <button
                onClick={() => {
                  const backup = {
                    exportedAt: new Date().toISOString(),
                    settings: form,
                    cameras,
                    watchlist,
                    vehicles,
                    detections,
                  };
                  downloadTextFile(
                    `vahansight_backup_${new Date().toISOString().slice(0, 10)}.json`,
                    JSON.stringify(backup, null, 2),
                    'application/json',
                  );
                }}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium border border-[#242E3A] text-[#E6EDF3] rounded-lg hover:bg-[#161C24] cursor-pointer"
              >
                <Download className="w-3.5 h-3.5 text-[#F59E0B]" />
                Full Backup (JSON)
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Real Ground-Truth Evaluation Metrics */}
      <div className="bg-[#11161D] border border-[#242E3A] rounded-xl p-6 space-y-4">
        <div>
          <h2 className="text-sm font-semibold text-[#E6EDF3]">Model Evaluation Metrics (Ground-Truth Samples)</h2>
          <p className="text-xs text-[#647182] mt-0.5">
            Computed exclusively from ground-truth plate checks you record inside Live Monitor. No synthetic benchmarks are shown.
          </p>
        </div>

        {!evalSummary ? (
          <div className="border border-dashed border-[#242E3A] rounded-lg p-6 text-center text-xs text-[#8B98A8]">
            No evaluation samples logged yet. Scan a traffic image or video frame in Live Monitor and enter its true registration number to measure real Precision, Recall, F1, Exact-Match OCR accuracy, and FPS.
          </div>
        ) : (
          <>
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
              <div className="bg-[#0B0F14] border border-[#242E3A] rounded-lg p-3">
                <p className="text-[11px] text-[#647182]">Samples</p>
                <p className="font-mono tabular-nums text-lg font-semibold text-[#E6EDF3] mt-1">{evalSummary.n}</p>
              </div>
              <div className="bg-[#0B0F14] border border-[#242E3A] rounded-lg p-3">
                <p className="text-[11px] text-[#647182]">Precision</p>
                <p className="font-mono tabular-nums text-lg font-semibold text-[#38BDF8] mt-1">{evalSummary.precision}%</p>
              </div>
              <div className="bg-[#0B0F14] border border-[#242E3A] rounded-lg p-3">
                <p className="text-[11px] text-[#647182]">Recall</p>
                <p className="font-mono tabular-nums text-lg font-semibold text-[#38BDF8] mt-1">{evalSummary.recall}%</p>
              </div>
              <div className="bg-[#0B0F14] border border-[#242E3A] rounded-lg p-3">
                <p className="text-[11px] text-[#647182]">F1-Score</p>
                <p className="font-mono tabular-nums text-lg font-semibold text-[#22C55E] mt-1">{evalSummary.f1}%</p>
              </div>
              <div className="bg-[#0B0F14] border border-[#242E3A] rounded-lg p-3">
                <p className="text-[11px] text-[#647182]">OCR Exact Match</p>
                <p className="font-mono tabular-nums text-lg font-semibold text-[#F59E0B] mt-1">{evalSummary.exactPct}%</p>
              </div>
              <div className="bg-[#0B0F14] border border-[#242E3A] rounded-lg p-3">
                <p className="text-[11px] text-[#647182]">Est. FPS / Latency</p>
                <p className="font-mono tabular-nums text-lg font-semibold text-[#E6EDF3] mt-1">
                  {evalSummary.estFps} <span className="text-[11px] text-[#647182] font-normal">({evalSummary.avgLatency}ms)</span>
                </p>
              </div>
            </div>

            <div className="overflow-x-auto border-t border-[#242E3A] pt-3">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-[#242E3A] text-[#647182]">
                    <th className="py-2 px-3">Timestamp</th>
                    <th className="py-2 px-3">Ground Truth</th>
                    <th className="py-2 px-3">Predicted</th>
                    <th className="py-2 px-3">Match</th>
                    <th className="py-2 px-3 text-right">OCR Conf</th>
                    <th className="py-2 px-3 text-right">Latency</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#242E3A]">
                  {evalCases.slice(0, 10).map((c) => (
                    <tr key={c.id}>
                      <td className="py-2 px-3 font-mono tabular-nums text-[#647182]">{formatTimestamp(c.createdAt)}</td>
                      <td className="py-2 px-3 plate-mono text-[#E6EDF3]">{c.groundTruthPlate}</td>
                      <td className="py-2 px-3 plate-mono text-[#8B98A8]">{c.predictedPlate || '—'}</td>
                      <td className={`py-2 px-3 font-medium ${c.exactMatch ? 'text-[#22C55E]' : 'text-[#EF4444]'}`}>
                        {c.exactMatch ? 'Exact' : 'Mismatch'}
                      </td>
                      <td className="py-2 px-3 text-right font-mono tabular-nums text-[#E6EDF3]">
                        {Math.round(c.ocrConfidence * 100)}%
                      </td>
                      <td className="py-2 px-3 text-right font-mono tabular-nums text-[#647182]">{c.latencyMs} ms</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
