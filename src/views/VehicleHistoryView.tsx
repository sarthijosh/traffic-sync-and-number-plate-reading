import { useMemo, useState } from 'react';
import { Bell, BellOff, Download, Flag, Search, ShieldAlert, Trash2, X } from 'lucide-react';
import { PlateDisplay, StatusText } from '@/src/components/PlateBadge';
import { formatDwellDuration } from '@/src/lib/alerts';
import { exportVehiclesCsv, formatTimestamp, toDate } from '@/src/lib/exportUtils';
import {
  createWatchlistEntry,
  deleteWatchlistEntry,
  updateWatchlistAlert,
} from '@/src/lib/firestoreRepo';
import type {
  DetectionRecord,
  VehicleCategory,
  VehicleRecord,
  WatchlistEntry,
  WatchlistListType,
} from '@/src/types/anpr';

interface VehicleHistoryViewProps {
  uid: string;
  vehicles: VehicleRecord[];
  detections: DetectionRecord[];
  watchlist: WatchlistEntry[];
  onInspectDetection: (d: DetectionRecord) => void;
  onWatchlistChanged: (msg: string) => void;
}

const LIST_LABELS: Record<WatchlistListType, string> = {
  blacklist: 'Blacklist',
  watch: 'Watch',
  vip: 'VIP / Authorized',
};

const LIST_COLORS: Record<WatchlistListType, string> = {
  blacklist: 'text-[#FCA5A5]',
  watch: 'text-[#F59E0B]',
  vip: 'text-[#22C55E]',
};

function computeDwellStats(events: DetectionRecord[]): {
  lastDwellMs: number | null;
  avgDwellMs: number | null;
  currentlyInside: boolean;
} {
  if (events.length === 0) return { lastDwellMs: null, avgDwellMs: null, currentlyInside: false };
  const chronological = [...events]
    .map((e) => ({ dir: e.direction, ts: toDate(e.detectedAt)?.getTime() ?? 0 }))
    .filter((e) => e.ts > 0)
    .sort((a, b) => a.ts - b.ts);

  let pendingEntryTs: number | null = null;
  const durations: number[] = [];

  for (const ev of chronological) {
    if (ev.dir === 'entry') {
      pendingEntryTs = ev.ts;
    } else if (ev.dir === 'exit' && pendingEntryTs !== null && ev.ts > pendingEntryTs) {
      durations.push(ev.ts - pendingEntryTs);
      pendingEntryTs = null;
    }
  }

  // Fallback: span between first and last seen when directions aren't paired yet
  const avgDwellMs =
    durations.length > 0
      ? Math.round(durations.reduce((sum, d) => sum + d, 0) / durations.length)
      : null;

  return {
    lastDwellMs: durations.length > 0 ? durations[durations.length - 1] : null,
    avgDwellMs,
    currentlyInside: pendingEntryTs !== null,
  };
}

export function VehicleHistoryView({
  uid,
  vehicles,
  detections,
  watchlist,
  onInspectDetection,
  onWatchlistChanged,
}: VehicleHistoryViewProps) {
  const [activeTab, setActiveTab] = useState<'registry' | 'watchlist'>('registry');
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState<'All' | VehicleCategory>('All');
  const [status, setStatus] = useState<'all' | 'verified' | 'review' | 'rejected'>('all');
  const [selectedVehicle, setSelectedVehicle] = useState<VehicleRecord | null>(null);

  // Watchlist form state
  const [wlPlate, setWlPlate] = useState('');
  const [wlLabel, setWlLabel] = useState('');
  const [wlType, setWlType] = useState<WatchlistListType>('blacklist');
  const [wlReason, setWlReason] = useState('');
  const [wlAlert, setWlAlert] = useState(true);
  const [wlBusy, setWlBusy] = useState(false);
  const [wlError, setWlError] = useState<string | null>(null);

  const watchlistByPlate = useMemo(() => {
    const map = new Map<string, WatchlistEntry>();
    for (const w of watchlist) {
      map.set(w.normalizedPlate, w);
    }
    return map;
  }, [watchlist]);

  const detectionsByPlate = useMemo(() => {
    const map = new Map<string, DetectionRecord[]>();
    for (const d of detections) {
      const key = d.plateNumber.replace(/[^A-Z0-9]/g, '').toUpperCase() || d.vehicleKey;
      const list = map.get(key) || [];
      list.push(d);
      map.set(key, list);
    }
    return map;
  }, [detections]);

  const dwellByPlate = useMemo(() => {
    const map = new Map<string, ReturnType<typeof computeDwellStats>>();
    for (const v of vehicles) {
      const key = v.normalizedPlate || v.id;
      const evs = detectionsByPlate.get(key) || [];
      map.set(key, computeDwellStats(evs));
    }
    return map;
  }, [vehicles, detectionsByPlate]);

  const filtered = useMemo(() => {
    const q = search.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
    return vehicles.filter((v) => {
      if (category !== 'All' && v.category !== category) return false;
      if (status !== 'all' && v.validationStatus !== status) return false;
      if (q && !v.normalizedPlate.includes(q) && !v.plateNumber.toUpperCase().includes(q)) return false;
      return true;
    });
  }, [vehicles, search, category, status]);

  const timelineDetections = useMemo(() => {
    if (!selectedVehicle) return [];
    return detections.filter(
      (d) =>
        d.vehicleKey === selectedVehicle.id ||
        (selectedVehicle.normalizedPlate &&
          d.plateNumber.replace(/[^A-Z0-9]/g, '') === selectedVehicle.normalizedPlate),
    );
  }, [selectedVehicle, detections]);

  const selectedDwell = useMemo(() => computeDwellStats(timelineDetections), [timelineDetections]);

  const handleQuickFlag = (plate: string) => {
    setWlPlate(plate);
    setWlLabel('');
    setWlReason('Flagged from Vehicle Registry');
    setWlType('blacklist');
    setActiveTab('watchlist');
  };

  const handleAddWatchlist = async (e: React.FormEvent) => {
    e.preventDefault();
    setWlError(null);
    setWlBusy(true);
    try {
      await createWatchlistEntry(uid, {
        plateNumber: wlPlate,
        label: wlLabel || wlPlate,
        listType: wlType,
        reason: wlReason,
        alertEnabled: wlAlert,
      });
      setWlPlate('');
      setWlLabel('');
      setWlReason('');
      onWatchlistChanged('Watchlist updated.');
    } catch (err) {
      setWlError(err instanceof Error ? err.message : 'Unable to save watchlist rule.');
    } finally {
      setWlBusy(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Sub-navigation tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#242E3A] pb-3">
        <div className="flex items-center gap-2">
          <button
            onClick={() => setActiveTab('registry')}
            className={`px-3.5 py-2 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap cursor-pointer ${
              activeTab === 'registry'
                ? 'bg-[#1C2430] text-[#F59E0B]'
                : 'text-[#8B98A8] hover:text-[#E6EDF3] hover:bg-[#161C24]'
            }`}
          >
            Vehicle Registry ({vehicles.length})
          </button>
          <button
            onClick={() => setActiveTab('watchlist')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap cursor-pointer ${
              activeTab === 'watchlist'
                ? 'bg-[#1C2430] text-[#F59E0B]'
                : 'text-[#8B98A8] hover:text-[#E6EDF3] hover:bg-[#161C24]'
            }`}
          >
            <ShieldAlert className="w-3.5 h-3.5" />
            Watchlist & Alerts ({watchlist.length})
          </button>
        </div>

        {activeTab === 'registry' && (
          <button
            onClick={() => exportVehiclesCsv(filtered)}
            disabled={filtered.length === 0}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium border border-[#242E3A] text-[#E6EDF3] rounded-lg hover:bg-[#161C24] disabled:opacity-40 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            Export CSV
          </button>
        )}
      </div>

      {activeTab === 'registry' ? (
        <>
          {/* Search and filter toolbar */}
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative flex-1 min-w-[240px] max-w-sm">
              <Search className="w-4 h-4 text-[#647182] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search registration number (e.g. GJ01AB1234)"
                className="w-full bg-[#11161D] border border-[#242E3A] rounded-lg pl-9 pr-3 py-2 text-xs text-[#E6EDF3] placeholder:text-[#647182] focus:outline-none focus:border-[#38BDF8]"
              />
            </div>

            <select
              value={category}
              onChange={(e) => setCategory(e.target.value as typeof category)}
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

            <select
              value={status}
              onChange={(e) => setStatus(e.target.value as typeof status)}
              className="bg-[#11161D] border border-[#242E3A] rounded-lg px-3 py-2 text-xs text-[#E6EDF3]"
            >
              <option value="all">All statuses</option>
              <option value="verified">Verified</option>
              <option value="review">Needs review</option>
              <option value="rejected">Rejected</option>
            </select>
          </div>

          {/* Main split */}
          <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
            <div className={`${selectedVehicle ? 'xl:col-span-8' : 'xl:col-span-12'} bg-[#11161D] border border-[#242E3A] rounded-xl overflow-hidden`}>
              <div className="px-5 py-3.5 border-b border-[#242E3A] flex items-center justify-between">
                <h2 className="text-sm font-semibold text-[#E6EDF3]">Unique Vehicle Registry</h2>
                <span className="font-mono tabular-nums text-xs text-[#647182]">{filtered.length} vehicles</span>
              </div>

              {filtered.length === 0 ? (
                <div className="p-10 text-center text-sm text-[#8B98A8]">
                  {vehicles.length === 0
                    ? 'No vehicles stored yet. Detections saved from Live Monitor will populate this registry.'
                    : 'No vehicles match your search criteria.'}
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-[#242E3A] text-xs font-medium text-[#647182]">
                        <th className="py-2.5 px-5">Plate Number</th>
                        <th className="py-2.5 px-4">Category</th>
                        <th className="py-2.5 px-4 text-right">Visits</th>
                        <th className="py-2.5 px-4 text-right">Avg Dwell</th>
                        <th className="py-2.5 px-4 text-right">Best Conf</th>
                        <th className="py-2.5 px-4">Status</th>
                        <th className="py-2.5 px-4">Watchlist</th>
                        <th className="py-2.5 px-5 text-right">Last Seen</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#242E3A] text-sm">
                      {filtered.map((v) => {
                        const wl = watchlistByPlate.get(v.normalizedPlate);
                        const dwell = dwellByPlate.get(v.normalizedPlate || v.id);
                        return (
                          <tr
                            key={v.id}
                            onClick={() => setSelectedVehicle(v)}
                            className={`transition-colors cursor-pointer ${
                              selectedVehicle?.id === v.id ? 'bg-[#161C24]' : 'hover:bg-[#161C24]/70'
                            }`}
                          >
                            <td className="py-2.5 px-5">
                              <PlateDisplay plateNumber={v.plateNumber} plateFormat={v.plateFormat} compact />
                            </td>
                            <td className="py-2.5 px-4 text-[#E6EDF3] whitespace-nowrap">{v.category}</td>
                            <td className="py-2.5 px-4 text-right font-mono tabular-nums whitespace-nowrap">
                              <span className={v.visitCount >= 3 ? 'text-[#F59E0B] font-semibold' : 'text-[#E6EDF3]'}>
                                {v.visitCount}
                              </span>
                            </td>
                            <td className="py-2.5 px-4 text-right font-mono tabular-nums text-xs text-[#8B98A8] whitespace-nowrap">
                              {dwell?.avgDwellMs !== null && dwell?.avgDwellMs !== undefined
                                ? formatDwellDuration(dwell.avgDwellMs)
                                : dwell?.currentlyInside
                                  ? 'Active'
                                  : '—'}
                            </td>
                            <td className="py-2.5 px-4 text-right font-mono tabular-nums text-[#E6EDF3]">
                              {Math.round(v.bestConfidence * 100)}%
                            </td>
                            <td className="py-2.5 px-4 whitespace-nowrap">
                              <StatusText status={v.validationStatus} />
                            </td>
                            <td className="py-2.5 px-4 whitespace-nowrap text-xs">
                              {wl ? (
                                <span className={`font-medium ${LIST_COLORS[wl.listType]}`}>
                                  {LIST_LABELS[wl.listType]}
                                </span>
                              ) : (
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    handleQuickFlag(v.normalizedPlate || v.plateNumber);
                                  }}
                                  className="inline-flex items-center gap-1 text-[#647182] hover:text-[#F59E0B] cursor-pointer"
                                  title="Add to watchlist"
                                >
                                  <Flag className="w-3 h-3" />
                                  Flag
                                </button>
                              )}
                            </td>
                            <td className="py-2.5 px-5 text-right font-mono tabular-nums text-xs text-[#647182] whitespace-nowrap">
                              {formatTimestamp(v.lastSeenAt)}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            {/* Selected vehicle timeline */}
            {selectedVehicle && (
              <div className="xl:col-span-4 bg-[#11161D] border border-[#242E3A] rounded-xl overflow-hidden">
                <div className="px-4 py-3.5 border-b border-[#242E3A] flex items-center justify-between gap-2">
                  <div className="space-y-1">
                    <PlateDisplay plateNumber={selectedVehicle.plateNumber} plateFormat={selectedVehicle.plateFormat} compact />
                    <p className="text-[11px] text-[#647182]">
                      First seen {formatTimestamp(selectedVehicle.firstSeenAt)}
                    </p>
                  </div>
                  <button
                    onClick={() => setSelectedVehicle(null)}
                    className="p-1.5 text-[#8B98A8] hover:text-[#E6EDF3] rounded-md cursor-pointer"
                    aria-label="Close timeline"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                {/* Dwell-time & repeat-visitor summary */}
                <div className="grid grid-cols-3 border-b border-[#242E3A] divide-x divide-[#242E3A] bg-[#0B0F14]/60 text-center">
                  <div className="py-2.5 px-2">
                    <p className="text-[10px] text-[#647182]">Visits</p>
                    <p className={`font-mono tabular-nums text-sm font-semibold mt-0.5 ${selectedVehicle.visitCount >= 3 ? 'text-[#F59E0B]' : 'text-[#E6EDF3]'}`}>
                      {selectedVehicle.visitCount}
                    </p>
                  </div>
                  <div className="py-2.5 px-2">
                    <p className="text-[10px] text-[#647182]">Last Dwell</p>
                    <p className="font-mono tabular-nums text-sm font-semibold text-[#E6EDF3] mt-0.5">
                      {selectedDwell.lastDwellMs !== null ? formatDwellDuration(selectedDwell.lastDwellMs) : '—'}
                    </p>
                  </div>
                  <div className="py-2.5 px-2">
                    <p className="text-[10px] text-[#647182]">State</p>
                    <p className={`text-xs font-medium mt-1 ${selectedDwell.currentlyInside ? 'text-[#22C55E]' : 'text-[#8B98A8]'}`}>
                      {selectedDwell.currentlyInside ? 'Inside' : 'Exited / N/A'}
                    </p>
                  </div>
                </div>

                <div className="px-4 py-2.5 border-b border-[#242E3A] flex items-center justify-between text-xs">
                  <span className="text-[#8B98A8]">
                    {watchlistByPlate.get(selectedVehicle.normalizedPlate)
                      ? `Listed: ${LIST_LABELS[watchlistByPlate.get(selectedVehicle.normalizedPlate)!.listType]}`
                      : 'Not on watchlist'}
                  </span>
                  <button
                    onClick={() => handleQuickFlag(selectedVehicle.normalizedPlate || selectedVehicle.plateNumber)}
                    className="inline-flex items-center gap-1 text-[#F59E0B] hover:underline cursor-pointer"
                  >
                    <Flag className="w-3 h-3" />
                    {watchlistByPlate.get(selectedVehicle.normalizedPlate) ? 'Manage Rule' : 'Add to Watchlist'}
                  </button>
                </div>

                <div className="divide-y divide-[#242E3A] max-h-[420px] overflow-y-auto">
                  {timelineDetections.length === 0 ? (
                    <div className="p-6 text-xs text-[#647182] text-center">
                      No individual events loaded in current window.
                    </div>
                  ) : (
                    timelineDetections.map((d) => (
                      <button
                        key={d.id}
                        onClick={() => onInspectDetection(d)}
                        className="w-full text-left px-4 py-3 hover:bg-[#161C24] transition-colors cursor-pointer space-y-1"
                      >
                        <div className="flex items-center justify-between text-xs">
                          <span className="text-[#E6EDF3] font-medium">{d.cameraName}</span>
                          <span className="font-mono tabular-nums text-[#8B98A8] capitalize">{d.direction}</span>
                        </div>
                        <div className="flex items-center justify-between text-[11px] text-[#647182]">
                          <span className="font-mono tabular-nums">{formatTimestamp(d.detectedAt)}</span>
                          <span className="font-mono tabular-nums">OCR {Math.round(d.ocrConfidence * 100)}%</span>
                        </div>
                      </button>
                    ))
                  )}
                </div>
              </div>
            )}
          </div>
        </>
      ) : (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
          {/* Add watchlist entry form */}
          <form
            onSubmit={(e) => void handleAddWatchlist(e)}
            className="xl:col-span-4 bg-[#11161D] border border-[#242E3A] rounded-xl p-5 space-y-4"
          >
            <div>
              <h2 className="text-sm font-semibold text-[#E6EDF3]">Flag a Plate Number</h2>
              <p className="text-xs text-[#647182] mt-0.5">
                Live Monitor plays an alert chime and highlights the vehicle box when matched.
              </p>
            </div>

            <div>
              <label className="block text-xs text-[#8B98A8] mb-1">Registration Number</label>
              <input
                value={wlPlate}
                onChange={(e) => setWlPlate(e.target.value.toUpperCase())}
                placeholder="e.g. GJ01AB1234"
                maxLength={20}
                required
                className="w-full bg-[#0B0F14] border border-[#242E3A] rounded-lg px-3 py-2 text-xs plate-mono text-[#E6EDF3] focus:outline-none focus:border-[#38BDF8]"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs text-[#8B98A8] mb-1">List Type</label>
                <select
                  value={wlType}
                  onChange={(e) => setWlType(e.target.value as WatchlistListType)}
                  className="w-full bg-[#0B0F14] border border-[#242E3A] rounded-lg px-3 py-2 text-xs text-[#E6EDF3]"
                >
                  <option value="blacklist">Blacklist</option>
                  <option value="watch">Watch</option>
                  <option value="vip">VIP / Authorized</option>
                </select>
              </div>
              <div>
                <label className="block text-xs text-[#8B98A8] mb-1">Label</label>
                <input
                  value={wlLabel}
                  onChange={(e) => setWlLabel(e.target.value)}
                  placeholder="e.g. Gate Permit"
                  maxLength={80}
                  className="w-full bg-[#0B0F14] border border-[#242E3A] rounded-lg px-3 py-2 text-xs text-[#E6EDF3] focus:outline-none focus:border-[#38BDF8]"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs text-[#8B98A8] mb-1">Reason / Operator Note</label>
              <input
                value={wlReason}
                onChange={(e) => setWlReason(e.target.value)}
                placeholder="Optional note shown in alert banner"
                maxLength={200}
                className="w-full bg-[#0B0F14] border border-[#242E3A] rounded-lg px-3 py-2 text-xs text-[#E6EDF3] focus:outline-none focus:border-[#38BDF8]"
              />
            </div>

            <label className="flex items-center gap-2 text-xs text-[#E6EDF3] cursor-pointer">
              <input
                type="checkbox"
                checked={wlAlert}
                onChange={(e) => setWlAlert(e.target.checked)}
                className="accent-[#F59E0B] w-4 h-4"
              />
              Enable live visual & audio alert
            </label>

            {wlError && <p className="text-xs text-[#FCA5A5]">{wlError}</p>}

            <button
              type="submit"
              disabled={wlBusy || !wlPlate.trim()}
              className="w-full py-2 text-xs font-semibold bg-[#F59E0B] text-[#0B0F14] rounded-lg hover:bg-[#D97706] disabled:opacity-50 cursor-pointer"
            >
              {wlBusy ? 'Saving...' : 'Save Watchlist Rule'}
            </button>
          </form>

          {/* Active watchlist table */}
          <div className="xl:col-span-8 bg-[#11161D] border border-[#242E3A] rounded-xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-[#242E3A] flex items-center justify-between">
              <h2 className="text-sm font-semibold text-[#E6EDF3]">Active Watchlist Rules</h2>
              <span className="font-mono tabular-nums text-xs text-[#647182]">{watchlist.length} plates</span>
            </div>

            {watchlist.length === 0 ? (
              <div className="p-10 text-center text-sm text-[#8B98A8]">
                No plates on the watchlist yet. Add a registration number to receive live alerts in Live Monitor.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-[#242E3A] text-xs font-medium text-[#647182]">
                      <th className="py-2.5 px-5">Plate</th>
                      <th className="py-2.5 px-4">List</th>
                      <th className="py-2.5 px-4">Label</th>
                      <th className="py-2.5 px-4">Reason</th>
                      <th className="py-2.5 px-4 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#242E3A] text-sm">
                    {watchlist.map((entry) => (
                      <tr key={entry.id} className="hover:bg-[#161C24]/70 transition-colors">
                        <td className="py-2.5 px-5">
                          <PlateDisplay plateNumber={entry.normalizedPlate} plateFormat="Standard State" compact />
                        </td>
                        <td className="py-2.5 px-4 text-xs font-medium whitespace-nowrap">
                          <span className={LIST_COLORS[entry.listType]}>{LIST_LABELS[entry.listType]}</span>
                        </td>
                        <td className="py-2.5 px-4 text-xs text-[#E6EDF3] whitespace-nowrap">{entry.label}</td>
                        <td className="py-2.5 px-4 text-xs text-[#8B98A8] max-w-[220px] truncate">
                          {entry.reason || '—'}
                        </td>
                        <td className="py-2.5 px-4 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-2">
                            <button
                              onClick={() =>
                                void updateWatchlistAlert(uid, entry.id, {
                                  label: entry.label,
                                  listType: entry.listType,
                                  reason: entry.reason,
                                  alertEnabled: !entry.alertEnabled,
                                }).then(() => onWatchlistChanged(entry.alertEnabled ? 'Alert muted.' : 'Alert enabled.'))
                              }
                              className={`p-1.5 rounded-md border border-[#242E3A] cursor-pointer ${
                                entry.alertEnabled ? 'text-[#22C55E]' : 'text-[#647182]'
                              }`}
                              title={entry.alertEnabled ? 'Mute alert' : 'Enable alert'}
                            >
                              {entry.alertEnabled ? <Bell className="w-3.5 h-3.5" /> : <BellOff className="w-3.5 h-3.5" />}
                            </button>
                            <button
                              onClick={() =>
                                void deleteWatchlistEntry(uid, entry.id, entry.normalizedPlate).then(() =>
                                  onWatchlistChanged(`Removed ${entry.normalizedPlate}.`),
                                )
                              }
                              className="p-1.5 rounded-md border border-[#242E3A] text-[#FCA5A5] hover:bg-[#EF4444]/10 cursor-pointer"
                              title="Delete watchlist entry"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
