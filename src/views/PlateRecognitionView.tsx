import { useEffect, useState } from 'react';
import { Check, Pencil, X } from 'lucide-react';
import { getLocalCrop } from '@/src/lib/indexedDb';
import { correctDetectionPlate } from '@/src/lib/firestoreRepo';
import { INDIAN_STATE_CODES, validateIndianPlate } from '@/src/lib/indianPlate';
import { formatTimestamp } from '@/src/lib/exportUtils';
import { PlateDisplay, StatusText } from '@/src/components/PlateBadge';
import { PreprocessPreview } from '@/src/components/PreprocessPreview';
import type { DetectionRecord, LocalCropBundle, PreprocessMode } from '@/src/types/anpr';

interface PlateRecognitionViewProps {
  uid: string;
  detections: DetectionRecord[];
  selectedDetection: DetectionRecord | null;
  onSelectDetection: (d: DetectionRecord) => void;
  ocrThreshold: number;
  onPlateUpdated: () => void;
}

const PREPROCESS_STAGES: Array<{ mode: PreprocessMode; label: string; desc: string }> = [
  { mode: 'original', label: 'Original Crop', desc: 'Raw localized ROI' },
  { mode: 'denoise', label: 'Noise Reduction', desc: '3×3 smoothing kernel' },
  { mode: 'grayscale', label: 'Grayscale + Contrast', desc: 'Luminance stretch' },
  { mode: 'adaptive', label: 'Adaptive Threshold', desc: 'Integral mean binary' },
  { mode: 'sharpened', label: 'Sharpened', desc: 'Edge emphasis kernel' },
];

export function PlateRecognitionView({
  uid,
  detections,
  selectedDetection,
  onSelectDetection,
  ocrThreshold,
  onPlateUpdated,
}: PlateRecognitionViewProps) {
  const active = selectedDetection || detections[0] || null;
  const [crop, setCrop] = useState<LocalCropBundle | null>(null);
  const [editing, setEditing] = useState(false);
  const [editValue, setEditValue] = useState('');
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<'all' | 'verified' | 'review' | 'rejected'>('all');

  useEffect(() => {
    setEditing(false);
    setFeedback(null);
    setErrorMsg(null);
    if (!active) {
      setCrop(null);
      return;
    }
    setEditValue(active.plateNumber === 'UNREADABLE' ? '' : active.plateNumber);
    let cancelled = false;
    void getLocalCrop(active.id).then((bundle) => {
      if (!cancelled) setCrop(bundle);
    });
    return () => {
      cancelled = true;
    };
  }, [active]);

  const filteredList = detections.filter((d) =>
    statusFilter === 'all' ? true : d.validationStatus === statusFilter,
  );

  const validationInfo = active
    ? validateIndianPlate(active.rawOcrText || active.plateNumber, active.ocrConfidence, ocrThreshold)
    : null;

  const handleSaveEdit = async () => {
    if (!active) return;
    setSaving(true);
    setErrorMsg(null);
    setFeedback(null);
    try {
      await correctDetectionPlate(uid, active, editValue, ocrThreshold);
      setEditing(false);
      setFeedback('Plate corrected and logged to the audit trail.');
      onPlateUpdated();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to save plate correction.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
      {/* Left list */}
      <div className="xl:col-span-4 bg-[#11161D] border border-[#242E3A] rounded-xl overflow-hidden">
        <div className="p-4 border-b border-[#242E3A] space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-[#E6EDF3]">Plate Queue</h2>
            <span className="font-mono tabular-nums text-xs text-[#647182]">{filteredList.length}</span>
          </div>
          <div className="flex items-center gap-1 p-1 bg-[#0B0F14] border border-[#242E3A] rounded-lg">
            {(['all', 'verified', 'review', 'rejected'] as const).map((st) => (
              <button
                key={st}
                onClick={() => setStatusFilter(st)}
                className={`flex-1 py-1 text-[11px] font-medium rounded-md capitalize transition-colors cursor-pointer ${
                  statusFilter === st ? 'bg-[#1C2430] text-[#E6EDF3]' : 'text-[#647182] hover:text-[#E6EDF3]'
                }`}
              >
                {st}
              </button>
            ))}
          </div>
        </div>

        <div className="max-h-[580px] overflow-y-auto divide-y divide-[#242E3A]">
          {filteredList.length === 0 ? (
            <div className="p-6 text-center text-xs text-[#647182]">
              No plates match this validation status yet.
            </div>
          ) : (
            filteredList.map((det) => (
              <button
                key={det.id}
                onClick={() => onSelectDetection(det)}
                className={`w-full text-left px-4 py-3 transition-colors cursor-pointer flex items-center justify-between gap-3 ${
                  active?.id === det.id ? 'bg-[#161C24]' : 'hover:bg-[#161C24]/60'
                }`}
              >
                <div className="space-y-1 min-w-0">
                  <PlateDisplay plateNumber={det.plateNumber} plateFormat={det.plateFormat} compact />
                  <p className="text-[11px] text-[#647182] truncate">
                    {det.category} · {det.cameraName} · {det.readability}
                  </p>
                </div>
                <div className="text-right shrink-0 space-y-0.5">
                  <div className="font-mono tabular-nums text-xs text-[#E6EDF3]">
                    {Math.round(det.ocrConfidence * 100)}%
                  </div>
                  <StatusText status={det.validationStatus} />
                </div>
              </button>
            ))
          )}
        </div>
      </div>

      {/* Right detail & 4-stage preprocessing */}
      <div className="xl:col-span-8 space-y-5">
        {!active ? (
          <div className="bg-[#11161D] border border-[#242E3A] rounded-xl p-10 text-center text-sm text-[#8B98A8]">
            Scan a traffic frame in Live Monitor to inspect cropped plates and OpenCV-style preprocessing stages.
          </div>
        ) : (
          <>
            <div className="bg-[#11161D] border border-[#242E3A] rounded-xl p-5 space-y-5">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div className="space-y-2">
                  <div className="flex flex-wrap items-center gap-3">
                    <PlateDisplay plateNumber={active.plateNumber} plateFormat={active.plateFormat} />
                    <StatusText status={active.validationStatus} />
                    {active.operatorEdited && (
                      <span className="text-xs text-[#38BDF8]">Operator corrected</span>
                    )}
                  </div>
                  <p className="text-xs text-[#647182] tabular-nums">
                    {active.plateFormat}
                    {active.stateCode && INDIAN_STATE_CODES[active.stateCode]
                      ? ` · ${active.stateCode} (${INDIAN_STATE_CODES[active.stateCode]})`
                      : active.stateCode
                        ? ` · ${active.stateCode}`
                        : ''}
                    {' · '}
                    {formatTimestamp(active.detectedAt)}
                  </p>
                </div>

                {!editing ? (
                  <button
                    onClick={() => setEditing(true)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-[#242E3A] text-[#E6EDF3] rounded-lg hover:bg-[#161C24] transition-colors cursor-pointer"
                  >
                    <Pencil className="w-3.5 h-3.5" />
                    Correct Plate
                  </button>
                ) : (
                  <div className="flex items-center gap-2">
                    <input
                      value={editValue}
                      onChange={(e) => setEditValue(e.target.value.toUpperCase())}
                      placeholder="GJ01AB1234"
                      maxLength={20}
                      className="w-40 bg-[#0B0F14] border border-[#38BDF8] rounded-lg px-2.5 py-1.5 text-xs plate-mono text-[#E6EDF3] focus:outline-none"
                    />
                    <button
                      onClick={() => void handleSaveEdit()}
                      disabled={saving}
                      className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium bg-[#F59E0B] text-[#0B0F14] rounded-lg hover:bg-[#D97706] disabled:opacity-50 cursor-pointer"
                    >
                      <Check className="w-3.5 h-3.5" />
                      Save
                    </button>
                    <button
                      onClick={() => setEditing(false)}
                      className="p-1.5 border border-[#242E3A] rounded-lg text-[#8B98A8] hover:text-[#E6EDF3] cursor-pointer"
                      aria-label="Cancel edit"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}
              </div>

              {feedback && <p className="text-xs text-[#22C55E]">{feedback}</p>}
              {errorMsg && <p className="text-xs text-[#FCA5A5]">{errorMsg}</p>}

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 border-t border-[#242E3A] pt-4 text-xs">
                <div>
                  <span className="text-[#647182]">Raw OCR Text</span>
                  <p className="font-mono text-[#E6EDF3] mt-1 break-all">{active.rawOcrText || '—'}</p>
                </div>
                <div>
                  <span className="text-[#647182]">OCR Confidence</span>
                  <p className="font-mono tabular-nums text-[#E6EDF3] mt-1">
                    {Math.round(active.ocrConfidence * 100)}%
                  </p>
                </div>
                <div>
                  <span className="text-[#647182]">Readability</span>
                  <p className="text-[#E6EDF3] mt-1 capitalize">{active.readability}</p>
                </div>
                <div>
                  <span className="text-[#647182]">Vehicle / Track</span>
                  <p className="font-mono tabular-nums text-[#E6EDF3] mt-1">
                    {active.category} · #{active.trackId}
                  </p>
                </div>
              </div>

              {validationInfo && validationInfo.notes.length > 0 && (
                <div className="border-t border-[#242E3A] pt-4 space-y-1">
                  <p className="text-xs font-medium text-[#8B98A8]">Validation Checks</p>
                  {validationInfo.notes.map((n, i) => (
                    <p key={i} className="text-xs text-[#647182]">
                      {n}
                    </p>
                  ))}
                </div>
              )}
            </div>

            {/* Preprocessing Stages */}
            <div className="bg-[#11161D] border border-[#242E3A] rounded-xl p-5 space-y-4">
              <div>
                <h3 className="text-sm font-semibold text-[#E6EDF3]">Plate Image Preprocessing Pipeline</h3>
                <p className="text-xs text-[#647182] mt-0.5">
                  Cropped snapshots are cached locally in IndexedDB to keep Cloud Firestore fast and within free-tier document limits.
                </p>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {crop?.vehicleDataUrl && (
                  <div className="space-y-1.5">
                    <p className="text-xs font-medium text-[#E6EDF3]">Localized Vehicle Crop</p>
                    <div className="h-44 rounded-lg overflow-hidden border border-[#242E3A] bg-[#0B0F14]">
                      <img
                        src={crop.vehicleDataUrl}
                        alt={`Vehicle crop for ${active.plateNumber}`}
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-contain"
                      />
                    </div>
                  </div>
                )}

                <div className={`grid grid-cols-1 sm:grid-cols-2 gap-3 ${crop?.vehicleDataUrl ? '' : 'md:col-span-2 sm:grid-cols-3'}`}>
                  {PREPROCESS_STAGES.map((stage) => (
                    <div key={stage.mode} className="space-y-1">
                      <div className="flex items-baseline justify-between gap-2">
                        <span className="text-xs font-medium text-[#E6EDF3]">{stage.label}</span>
                        <span className="text-[11px] text-[#647182]">{stage.desc}</span>
                      </div>
                      <div className="h-20">
                        <PreprocessPreview
                          imageUrl={crop?.plateDataUrl || ''}
                          mode={stage.mode}
                          alt={`${stage.label} preview for ${active.plateNumber}`}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
