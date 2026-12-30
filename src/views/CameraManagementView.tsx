import React, { useState } from 'react';
import { Plus, Trash2, Shield } from 'lucide-react';
import { createCamera, removeCamera, updateCamera } from '@/src/lib/firestoreRepo';
import type { CameraRecord, CameraSourceType, DirectionMode } from '@/src/types/anpr';

interface CameraManagementViewProps {
  uid: string;
  cameras: CameraRecord[];
  onChanged: () => void;
}

export function CameraManagementView({ uid, cameras, onChanged }: CameraManagementViewProps) {
  const [cameraCode, setCameraCode] = useState('');
  const [name, setName] = useState('');
  const [location, setLocation] = useState('');
  const [sourceType, setSourceType] = useState<CameraSourceType>('webcam');
  const [sourceLabel, setSourceLabel] = useState('');
  const [entryLineY, setEntryLineY] = useState(0.6);
  const [directionMode, setDirectionMode] = useState<DirectionMode>('top-to-bottom-entry');
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);
    if (!cameraCode.trim() || !name.trim() || !location.trim()) {
      setErrorMsg('Camera code, name, and location are required.');
      return;
    }
    setSaving(true);
    try {
      await createCamera(uid, {
        cameraCode: cameraCode.trim(),
        name: name.trim(),
        location: location.trim(),
        sourceType,
        sourceLabel:
          sourceLabel.trim() ||
          (sourceType === 'webcam'
            ? 'Browser Media Stream'
            : sourceType === 'video'
              ? 'Uploaded Video File'
              : 'rtsp://camera-host:554/stream1'),
        hasCredentials: false,
        status: sourceType === 'rtsp' ? 'edge-only' : 'active',
        entryLineY,
        directionMode,
      });
      setCameraCode('');
      setName('');
      setLocation('');
      setSourceLabel('');
      setSuccessMsg('Camera profile saved. Embedded RTSP credentials are automatically redacted.');
      onChanged();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to save camera.');
    } finally {
      setSaving(false);
    }
  };

  const handleToggleStatus = async (cam: CameraRecord) => {
    if (cam.sourceType === 'rtsp') return;
    const next = cam.status === 'active' ? 'offline' : 'active';
    try {
      await updateCamera(uid, cam.id, { status: next });
      onChanged();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to update camera status.');
    }
  };

  const handleDelete = async (cam: CameraRecord) => {
    try {
      await removeCamera(uid, cam.id, cam.name);
      onChanged();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to remove camera.');
    }
  };

  return (
    <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
      {/* Add Camera Form */}
      <form
        onSubmit={(e) => void handleSubmit(e)}
        className="xl:col-span-4 bg-[#11161D] border border-[#242E3A] rounded-xl p-5 space-y-4"
      >
        <div className="space-y-1">
          <h2 className="text-sm font-semibold text-[#E6EDF3]">Register Camera Source</h2>
          <p className="text-xs text-[#647182]">
            Webcam and Video profiles run live in-browser. RTSP/CCTV streams are cataloged for the Python/OpenCV edge worker.
          </p>
        </div>

        <div className="space-y-3">
          <div>
            <label className="block text-xs text-[#8B98A8] mb-1">Camera Code</label>
            <input
              value={cameraCode}
              onChange={(e) => setCameraCode(e.target.value.toUpperCase())}
              placeholder="CAM-GATE-01"
              maxLength={32}
              className="w-full bg-[#0B0F14] border border-[#242E3A] rounded-lg px-3 py-2 text-xs font-mono text-[#E6EDF3] focus:outline-none focus:border-[#38BDF8]"
            />
          </div>

          <div>
            <label className="block text-xs text-[#8B98A8] mb-1">Display Name</label>
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Main Gate North"
              maxLength={80}
              className="w-full bg-[#0B0F14] border border-[#242E3A] rounded-lg px-3 py-2 text-xs text-[#E6EDF3] focus:outline-none focus:border-[#38BDF8]"
            />
          </div>

          <div>
            <label className="block text-xs text-[#8B98A8] mb-1">Location</label>
            <input
              value={location}
              onChange={(e) => setLocation(e.target.value)}
              placeholder="SG Highway Entry Lane 1"
              maxLength={120}
              className="w-full bg-[#0B0F14] border border-[#242E3A] rounded-lg px-3 py-2 text-xs text-[#E6EDF3] focus:outline-none focus:border-[#38BDF8]"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs text-[#8B98A8] mb-1">Source Type</label>
              <select
                value={sourceType}
                onChange={(e) => setSourceType(e.target.value as CameraSourceType)}
                className="w-full bg-[#0B0F14] border border-[#242E3A] rounded-lg px-3 py-2 text-xs text-[#E6EDF3]"
              >
                <option value="webcam">Webcam</option>
                <option value="video">Video File</option>
                <option value="rtsp">RTSP / CCTV</option>
              </select>
            </div>
            <div>
              <label className="block text-xs text-[#8B98A8] mb-1">Zone Line (Y)</label>
              <input
                type="number"
                min={0.1}
                max={0.9}
                step={0.05}
                value={entryLineY}
                onChange={(e) => setEntryLineY(Number(e.target.value))}
                className="w-full bg-[#0B0F14] border border-[#242E3A] rounded-lg px-3 py-2 text-xs font-mono tabular-nums text-[#E6EDF3]"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs text-[#8B98A8] mb-1">
              {sourceType === 'rtsp' ? 'RTSP Endpoint (credentials automatically masked)' : 'Source Label'}
            </label>
            <input
              value={sourceLabel}
              onChange={(e) => setSourceLabel(e.target.value)}
              placeholder={
                sourceType === 'rtsp'
                  ? 'rtsp://192.168.1.50:554/stream1'
                  : 'Default browser media device'
              }
              maxLength={180}
              className="w-full bg-[#0B0F14] border border-[#242E3A] rounded-lg px-3 py-2 text-xs font-mono text-[#E6EDF3] focus:outline-none focus:border-[#38BDF8]"
            />
          </div>

          <div>
            <label className="block text-xs text-[#8B98A8] mb-1">Entry Direction Rule</label>
            <select
              value={directionMode}
              onChange={(e) => setDirectionMode(e.target.value as DirectionMode)}
              className="w-full bg-[#0B0F14] border border-[#242E3A] rounded-lg px-3 py-2 text-xs text-[#E6EDF3]"
            >
              <option value="top-to-bottom-entry">Moving downward = Entry</option>
              <option value="bottom-to-top-entry">Moving upward = Entry</option>
            </select>
          </div>
        </div>

        <div className="flex items-start gap-2 text-[11px] text-[#647182] bg-[#0B0F14] border border-[#242E3A] rounded-lg p-3">
          <Shield className="w-3.5 h-3.5 text-[#38BDF8] shrink-0 mt-0.5" />
          <span>Passwords embedded in RTSP URIs are stripped before saving and never appear in logs or UI tables.</span>
        </div>

        {errorMsg && <p className="text-xs text-[#FCA5A5]">{errorMsg}</p>}
        {successMsg && <p className="text-xs text-[#22C55E]">{successMsg}</p>}

        <button
          type="submit"
          disabled={saving}
          className="w-full inline-flex items-center justify-center gap-1.5 py-2.5 text-xs font-semibold bg-[#F59E0B] text-[#0B0F14] rounded-lg hover:bg-[#D97706] disabled:opacity-60 cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          {saving ? 'Saving...' : 'Add Camera'}
        </button>
      </form>

      {/* Camera List */}
      <div className="xl:col-span-8 bg-[#11161D] border border-[#242E3A] rounded-xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-[#242E3A] flex items-center justify-between">
          <h2 className="text-sm font-semibold text-[#E6EDF3]">Managed Camera Directory</h2>
          <span className="font-mono tabular-nums text-xs text-[#647182]">{cameras.length} cameras</span>
        </div>

        {cameras.length === 0 ? (
          <div className="p-10 text-center text-sm text-[#8B98A8]">
            No cameras registered yet. Add your webcam, video source, or RTSP endpoint to track camera-wise traffic reports.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="border-b border-[#242E3A] text-xs font-medium text-[#647182]">
                  <th className="py-2.5 px-5">Code</th>
                  <th className="py-2.5 px-4">Camera & Location</th>
                  <th className="py-2.5 px-4">Type</th>
                  <th className="py-2.5 px-4">Endpoint</th>
                  <th className="py-2.5 px-4">Status</th>
                  <th className="py-2.5 px-5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#242E3A]">
                {cameras.map((cam) => (
                  <tr key={cam.id} className="hover:bg-[#161C24]/60">
                    <td className="py-3 px-5 font-mono text-xs text-[#38BDF8] whitespace-nowrap">{cam.cameraCode}</td>
                    <td className="py-3 px-4">
                      <p className="font-medium text-[#E6EDF3]">{cam.name}</p>
                      <p className="text-xs text-[#647182]">{cam.location}</p>
                    </td>
                    <td className="py-3 px-4 text-xs text-[#8B98A8] uppercase whitespace-nowrap">{cam.sourceType}</td>
                    <td className="py-3 px-4 font-mono text-xs text-[#647182] max-w-[200px] truncate">
                      {cam.sourceLabel}
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      <button
                        onClick={() => void handleToggleStatus(cam)}
                        disabled={cam.sourceType === 'rtsp'}
                        className={`text-xs font-medium capitalize ${
                          cam.status === 'active'
                            ? 'text-[#22C55E] cursor-pointer'
                            : cam.status === 'edge-only'
                              ? 'text-[#38BDF8]'
                              : 'text-[#8B98A8] cursor-pointer'
                        }`}
                      >
                        {cam.status === 'edge-only' ? 'Python edge' : cam.status}
                      </button>
                    </td>
                    <td className="py-3 px-5 text-right">
                      <button
                        onClick={() => void handleDelete(cam)}
                        className="p-1.5 text-[#647182] hover:text-[#EF4444] rounded-md transition-colors cursor-pointer"
                        aria-label={`Remove ${cam.name}`}
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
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
