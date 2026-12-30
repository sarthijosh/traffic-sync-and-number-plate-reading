import { useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Calendar, Download, Printer } from 'lucide-react';
import { exportDetectionsCsv, toDate, triggerPdfReportPrint } from '@/src/lib/exportUtils';
import type { CameraRecord, DetectionRecord, VehicleCategory } from '@/src/types/anpr';

interface AnalyticsViewProps {
  detections: DetectionRecord[];
  cameras: CameraRecord[];
}

type DatePreset = 'all' | 'today' | '7d' | '30d' | 'custom';

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const HOURS = Array.from({ length: 24 }, (_, h) => h);
const CATEGORIES: Array<VehicleCategory | 'all'> = [
  'all',
  'Car',
  'Motorcycle',
  'Bus',
  'Truck',
  'Auto-Rickshaw',
  'Other',
];

function heatmapColor(count: number, max: number): string {
  if (count <= 0 || max <= 0) return '#0B0F14';
  const ratio = count / max;
  if (ratio <= 0.25) return 'rgba(56, 189, 248, 0.28)';
  if (ratio <= 0.5) return 'rgba(56, 189, 248, 0.62)';
  if (ratio <= 0.78) return 'rgba(245, 158, 11, 0.72)';
  return 'rgba(239, 68, 68, 0.85)';
}

function getDateRangeLabel(preset: DatePreset, from: string, to: string): string {
  if (preset === 'today') return 'Today';
  if (preset === '7d') return 'Last 7 Days';
  if (preset === '30d') return 'Last 30 Days';
  if (preset === 'custom') {
    if (from && to) return `${from} to ${to}`;
    if (from) return `From ${from}`;
    if (to) return `Until ${to}`;
    return 'Custom Range';
  }
  return 'All Time';
}

export function AnalyticsView({ detections, cameras }: AnalyticsViewProps) {
  const [cameraFilter, setCameraFilter] = useState('all');
  const [categoryFilter, setCategoryFilter] = useState<VehicleCategory | 'all'>('all');
  const [datePreset, setDatePreset] = useState<DatePreset>('all');
  const [customFrom, setCustomFrom] = useState('');
  const [customTo, setCustomTo] = useState('');

  const scoped = useMemo(() => {
    const now = new Date();
    const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    let minMs = -Infinity;
    let maxMs = Infinity;

    if (datePreset === 'today') {
      minMs = startOfToday;
    } else if (datePreset === '7d') {
      minMs = startOfToday - 6 * 24 * 60 * 60 * 1000;
    } else if (datePreset === '30d') {
      minMs = startOfToday - 29 * 24 * 60 * 60 * 1000;
    } else if (datePreset === 'custom') {
      if (customFrom) {
        const parsed = new Date(`${customFrom}T00:00:00`).getTime();
        if (Number.isFinite(parsed)) minMs = parsed;
      }
      if (customTo) {
        const parsed = new Date(`${customTo}T23:59:59.999`).getTime();
        if (Number.isFinite(parsed)) maxMs = parsed;
      }
    }

    return detections.filter((d) => {
      if (cameraFilter !== 'all' && d.cameraId !== cameraFilter) return false;
      if (categoryFilter !== 'all' && d.category !== categoryFilter) return false;
      if (datePreset !== 'all') {
        const dt = toDate(d.detectedAt);
        if (!dt) return false;
        const ms = dt.getTime();
        if (ms < minMs || ms > maxMs) return false;
      }
      return true;
    });
  }, [detections, cameraFilter, categoryFilter, datePreset, customFrom, customTo]);

  const metrics = useMemo(() => {
    const hourly = Array.from({ length: 24 }, (_, h) => ({
      hour: `${String(h).padStart(2, '0')}h`,
      entry: 0,
      exit: 0,
      total: 0,
    }));
    const heatmap: number[][] = Array.from({ length: 7 }, () => Array(24).fill(0));
    const weekdayTotals = Array.from({ length: 7 }, (_, i) => ({ day: WEEKDAYS[i], count: 0 }));
    const dailyMap = new Map<string, number>();
    const catMap = new Map<string, number>();
    const camMap = new Map<string, { name: string; total: number; verified: number; entry: number; exit: number }>();
    const plateCounts = new Map<string, number>();

    let entryTotal = 0;
    let exitTotal = 0;
    let peakHour = '—';
    let peakCount = 0;
    let heatmapMax = 0;
    let busiestSlot = '—';

    for (const d of scoped) {
      const dt = toDate(d.detectedAt);
      if (dt) {
        const h = dt.getHours();
        const dow = dt.getDay();
        hourly[h].total += 1;
        if (d.direction === 'entry') hourly[h].entry += 1;
        if (d.direction === 'exit') hourly[h].exit += 1;
        heatmap[dow][h] += 1;
        weekdayTotals[dow].count += 1;
        if (heatmap[dow][h] > heatmapMax) {
          heatmapMax = heatmap[dow][h];
          busiestSlot = `${WEEKDAYS[dow]} ${String(h).padStart(2, '0')}:00`;
        }
        const dayKey = dt.toLocaleDateString('en-IN', { day: '2-digit', month: 'short' });
        dailyMap.set(dayKey, (dailyMap.get(dayKey) || 0) + 1);
      }
      if (d.direction === 'entry') entryTotal += 1;
      if (d.direction === 'exit') exitTotal += 1;
      catMap.set(d.category, (catMap.get(d.category) || 0) + 1);
      if (d.plateNumber) {
        plateCounts.set(d.plateNumber, (plateCounts.get(d.plateNumber) || 0) + 1);
      }

      const camEntry = camMap.get(d.cameraId) || {
        name: d.cameraName,
        total: 0,
        verified: 0,
        entry: 0,
        exit: 0,
      };
      camEntry.total += 1;
      if (d.validationStatus === 'verified') camEntry.verified += 1;
      if (d.direction === 'entry') camEntry.entry += 1;
      if (d.direction === 'exit') camEntry.exit += 1;
      camMap.set(d.cameraId, camEntry);
    }

    for (const h of hourly) {
      if (h.total > peakCount) {
        peakCount = h.total;
        peakHour = h.hour;
      }
    }

    const daily = Array.from(dailyMap.entries()).map(([day, count]) => ({ day, count }));
    const byCategory = Array.from(catMap.entries())
      .map(([category, count]) => ({ category, count }))
      .sort((a, b) => b.count - a.count);
    const byCamera = Array.from(camMap.values()).sort((a, b) => b.total - a.total);

    const activeHours = hourly.filter((h) => h.total > 0).length;
    const densityPerActiveHour = activeHours > 0 ? (scoped.length / activeHours).toFixed(1) : '0.0';
    const uniquePlates = plateCounts.size;
    const repeatPlates = Array.from(plateCounts.values()).filter((c) => c >= 2).length;
    const repeatRate = uniquePlates > 0 ? `${Math.round((repeatPlates / uniquePlates) * 100)}%` : '0%';
    const netBalance = entryTotal - exitTotal;

    return {
      hourly,
      heatmap,
      heatmapMax,
      busiestSlot,
      weekdayTotals,
      daily,
      byCategory,
      byCamera,
      entryTotal,
      exitTotal,
      netBalance,
      peakHour,
      peakCount,
      densityPerActiveHour,
      repeatRate,
      uniquePlates,
    };
  }, [scoped]);

  const rangeLabel = getDateRangeLabel(datePreset, customFrom, customTo);

  return (
    <div className="space-y-6">
      {/* Toolbar */}
      <div className="bg-[#11161D] border border-[#242E3A] rounded-xl p-4 flex flex-col gap-3 no-print">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={cameraFilter}
              onChange={(e) => setCameraFilter(e.target.value)}
              aria-label="Filter analytics by camera"
              className="bg-[#0B0F14] border border-[#242E3A] rounded-lg px-3 py-2 text-xs text-[#E6EDF3]"
            >
              <option value="all">All cameras ({detections.length} total)</option>
              {cameras.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.cameraCode} · {c.name}
                </option>
              ))}
            </select>

            <select
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value as VehicleCategory | 'all')}
              aria-label="Filter analytics by vehicle category"
              className="bg-[#0B0F14] border border-[#242E3A] rounded-lg px-3 py-2 text-xs text-[#E6EDF3]"
            >
              {CATEGORIES.map((cat) => (
                <option key={cat} value={cat}>
                  {cat === 'all' ? 'All vehicle types' : cat}
                </option>
              ))}
            </select>

            <div className="inline-flex items-center rounded-lg border border-[#242E3A] bg-[#0B0F14] p-0.5 text-xs">
              {(
                [
                  { id: 'all', label: 'All' },
                  { id: 'today', label: 'Today' },
                  { id: '7d', label: '7D' },
                  { id: '30d', label: '30D' },
                  { id: 'custom', label: 'Custom' },
                ] as const
              ).map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => setDatePreset(p.id)}
                  className={`px-2.5 py-1.5 rounded-md font-medium transition-colors whitespace-nowrap cursor-pointer ${
                    datePreset === p.id ? 'bg-[#1C2430] text-[#F59E0B]' : 'text-[#8B98A8] hover:text-[#E6EDF3]'
                  }`}
                >
                  {p.label}
                </button>
              ))}
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={() => exportDetectionsCsv(scoped, 'vahansight-analytics.csv')}
              disabled={scoped.length === 0}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium border border-[#242E3A] text-[#E6EDF3] rounded-lg hover:bg-[#161C24] disabled:opacity-40 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              Export CSV
            </button>
            <button
              onClick={triggerPdfReportPrint}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold bg-[#F59E0B] text-[#0B0F14] rounded-lg hover:bg-[#D97706] cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5" />
              Print / Save PDF
            </button>
          </div>
        </div>

        {datePreset === 'custom' && (
          <div className="flex flex-wrap items-center gap-3 pt-1 text-xs text-[#8B98A8]">
            <Calendar className="w-3.5 h-3.5 text-[#38BDF8]" />
            <label className="flex items-center gap-2">
              <span>From</span>
              <input
                type="date"
                value={customFrom}
                onChange={(e) => setCustomFrom(e.target.value)}
                className="bg-[#0B0F14] border border-[#242E3A] rounded-lg px-2.5 py-1.5 text-xs text-[#E6EDF3]"
              />
            </label>
            <label className="flex items-center gap-2">
              <span>To</span>
              <input
                type="date"
                value={customTo}
                onChange={(e) => setCustomTo(e.target.value)}
                className="bg-[#0B0F14] border border-[#242E3A] rounded-lg px-2.5 py-1.5 text-xs text-[#E6EDF3]"
              />
            </label>
          </div>
        )}
      </div>

      {/* Print header */}
      <div className="hidden print-only border-b border-slate-300 pb-3 mb-4">
        <h1 className="text-xl font-bold text-slate-900">VahanSight ANPR — Traffic Analytics Report</h1>
        <p className="text-xs text-slate-600">
          Generated {new Date().toLocaleString('en-IN')} · Range: {rangeLabel} · Camera:{' '}
          {cameraFilter === 'all' ? 'All' : cameraFilter} · Category:{' '}
          {categoryFilter === 'all' ? 'All' : categoryFilter}
        </p>
      </div>

      {/* KPI row */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
        <div className="bg-[#11161D] border border-[#242E3A] rounded-xl p-5 print-surface">
          <p className="text-xs text-[#8B98A8]">Total Vehicles</p>
          <p className="font-mono tabular-nums text-2xl font-semibold text-[#E6EDF3] mt-1.5">{scoped.length}</p>
          <p className="text-[11px] text-[#647182] mt-1">{rangeLabel}</p>
        </div>
        <div className="bg-[#11161D] border border-[#242E3A] rounded-xl p-5 print-surface">
          <p className="text-xs text-[#8B98A8]">Entry / Exit Ratio</p>
          <p className="font-mono tabular-nums text-2xl font-semibold text-[#38BDF8] mt-1.5">
            {metrics.entryTotal} / {metrics.exitTotal}
          </p>
          <p className="text-[11px] text-[#647182] mt-1 tabular-nums">
            Net inside: {metrics.netBalance >= 0 ? `+${metrics.netBalance}` : metrics.netBalance}
          </p>
        </div>
        <div className="bg-[#11161D] border border-[#242E3A] rounded-xl p-5 print-surface">
          <p className="text-xs text-[#8B98A8]">Peak Traffic Hour</p>
          <p className="font-mono tabular-nums text-2xl font-semibold text-[#F59E0B] mt-1.5">{metrics.peakHour}</p>
          <p className="text-[11px] text-[#647182] mt-1 tabular-nums">{metrics.peakCount} vehicles</p>
        </div>
        <div className="bg-[#11161D] border border-[#242E3A] rounded-xl p-5 print-surface">
          <p className="text-xs text-[#8B98A8]">Avg Density / Hour</p>
          <p className="font-mono tabular-nums text-2xl font-semibold text-[#22C55E] mt-1.5">
            {metrics.densityPerActiveHour}
          </p>
          <p className="text-[11px] text-[#647182] mt-1">Busiest: {metrics.busiestSlot}</p>
        </div>
        <div className="bg-[#11161D] border border-[#242E3A] rounded-xl p-5 print-surface">
          <p className="text-xs text-[#8B98A8]">Repeat Plates</p>
          <p className="font-mono tabular-nums text-2xl font-semibold text-[#E6EDF3] mt-1.5">{metrics.repeatRate}</p>
          <p className="text-[11px] text-[#647182] mt-1 tabular-nums">{metrics.uniquePlates} unique plates</p>
        </div>
      </div>

      {scoped.length === 0 ? (
        <div className="bg-[#11161D] border border-[#242E3A] rounded-xl p-10 text-center text-sm text-[#8B98A8]">
          No traffic records match the selected date range or filters. Try widening the range or scanning footage in Live Monitor.
        </div>
      ) : (
        <>
          {/* Traffic Congestion Heatmap (Day of Week × Hour of Day) */}
          <div className="bg-[#11161D] border border-[#242E3A] rounded-xl p-5 space-y-4 print-surface">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-semibold text-[#E6EDF3]">Traffic Congestion Heatmap</h2>
                <p className="text-xs text-[#647182] mt-0.5">
                  Vehicle intensity by day of week and hour (peak slot:{' '}
                  <span className="font-mono text-[#F59E0B]">{metrics.busiestSlot}</span>)
                </p>
              </div>
              <div className="flex items-center gap-1.5 text-[11px] text-[#647182]">
                <span>Low</span>
                <span className="w-3.5 h-3.5 rounded-sm border border-[#242E3A] bg-[#0B0F14]" />
                <span className="w-3.5 h-3.5 rounded-sm" style={{ backgroundColor: 'rgba(56, 189, 248, 0.28)' }} />
                <span className="w-3.5 h-3.5 rounded-sm" style={{ backgroundColor: 'rgba(56, 189, 248, 0.62)' }} />
                <span className="w-3.5 h-3.5 rounded-sm" style={{ backgroundColor: 'rgba(245, 158, 11, 0.72)' }} />
                <span className="w-3.5 h-3.5 rounded-sm" style={{ backgroundColor: 'rgba(239, 68, 68, 0.85)' }} />
                <span>Peak</span>
              </div>
            </div>

            <div className="overflow-x-auto">
              <div className="min-w-[680px] space-y-1.5">
                <div className="grid grid-cols-[44px_repeat(24,minmax(0,1fr))] gap-1 text-[10px] font-mono text-[#647182]">
                  <span />
                  {HOURS.map((h) => (
                    <span key={h} className="text-center tabular-nums">
                      {h % 2 === 0 ? String(h).padStart(2, '0') : ''}
                    </span>
                  ))}
                </div>
                {WEEKDAYS.map((day, dow) => (
                  <div key={day} className="grid grid-cols-[44px_repeat(24,minmax(0,1fr))] gap-1 items-center">
                    <span className="text-[11px] font-medium text-[#8B98A8]">{day}</span>
                    {HOURS.map((h) => {
                      const val = metrics.heatmap[dow][h];
                      return (
                        <div
                          key={`${dow}-${h}`}
                          title={`${day} ${String(h).padStart(2, '0')}:00 · ${val} vehicle${val === 1 ? '' : 's'}`}
                          style={{ backgroundColor: heatmapColor(val, metrics.heatmapMax) }}
                          className="h-6 rounded-sm border border-[#1C2430] flex items-center justify-center text-[10px] font-mono tabular-nums text-[#E6EDF3]/90 transition-transform hover:scale-110"
                        >
                          {val > 0 ? val : ''}
                        </div>
                      );
                    })}
                  </div>
                ))}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
            {/* Hourly Entry vs Exit */}
            <div className="xl:col-span-7 bg-[#11161D] border border-[#242E3A] rounded-xl p-5 print-surface">
              <h2 className="text-sm font-semibold text-[#E6EDF3] mb-4">Hourly Entry & Exit Flow</h2>
              <div className="h-[260px] w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={metrics.hourly} margin={{ top: 6, right: 8, left: -18, bottom: 0 }}>
                    <CartesianGrid stroke="#1C2430" strokeDasharray="3 3" vertical={false} />
                    <XAxis dataKey="hour" tick={{ fill: '#647182', fontSize: 10 }} axisLine={false} tickLine={false} interval={1} />
                    <YAxis tick={{ fill: '#647182', fontSize: 11 }} axisLine={false} tickLine={false} allowDecimals={false} />
                    <Tooltip
                      contentStyle={{ backgroundColor: '#161C24', border: '1px solid #242E3A', borderRadius: '8px', fontSize: '12px' }}
                    />
                    <Legend wrapperStyle={{ fontSize: '12px', color: '#8B98A8' }} />
                    <Bar dataKey="entry" name="Entry" stackId="a" fill="#22C55E" radius={[0, 0, 0, 0]} />
                    <Bar dataKey="exit" name="Exit" stackId="a" fill="#38BDF8" radius={[3, 3, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>

            {/* Category breakdown */}
            <div className="xl:col-span-5 bg-[#11161D] border border-[#242E3A] rounded-xl p-5 print-surface">
              <h2 className="text-sm font-semibold text-[#E6EDF3] mb-4">Vehicle Category Mix</h2>
              <div className="h-[260px] w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={metrics.byCategory} layout="vertical" margin={{ top: 4, right: 16, left: 16, bottom: 0 }}>
                    <CartesianGrid stroke="#1C2430" strokeDasharray="3 3" horizontal={false} />
                    <XAxis type="number" tick={{ fill: '#647182', fontSize: 11 }} axisLine={false} tickLine={false} allowDecimals={false} />
                    <YAxis type="category" dataKey="category" tick={{ fill: '#E6EDF3', fontSize: 12 }} axisLine={false} tickLine={false} width={96} />
                    <Tooltip
                      contentStyle={{ backgroundColor: '#161C24', border: '1px solid #242E3A', borderRadius: '8px', fontSize: '12px' }}
                    />
                    <Bar dataKey="count" name="Count" fill="#F59E0B" radius={[0, 4, 4, 0]} maxBarSize={28} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
          </div>

          {/* Daily trend + Day-of-week + Camera-wise report */}
          <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
            <div className="xl:col-span-5 bg-[#11161D] border border-[#242E3A] rounded-xl p-5 print-surface space-y-5">
              <div>
                <h2 className="text-sm font-semibold text-[#E6EDF3] mb-4">Daily Traffic Volume</h2>
                <div className="h-[190px] w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={metrics.daily} margin={{ top: 6, right: 8, left: -18, bottom: 0 }}>
                      <CartesianGrid stroke="#1C2430" strokeDasharray="3 3" vertical={false} />
                      <XAxis dataKey="day" tick={{ fill: '#8B98A8', fontSize: 11 }} axisLine={false} tickLine={false} />
                      <YAxis tick={{ fill: '#647182', fontSize: 11 }} axisLine={false} tickLine={false} allowDecimals={false} />
                      <Tooltip
                        contentStyle={{ backgroundColor: '#161C24', border: '1px solid #242E3A', borderRadius: '8px', fontSize: '12px' }}
                      />
                      <Bar dataKey="count" name="Vehicles" fill="#38BDF8" radius={[4, 4, 0, 0]} maxBarSize={42} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>

              <div className="border-t border-[#242E3A] pt-4">
                <h3 className="text-xs font-semibold text-[#8B98A8] mb-2.5">By Day of Week</h3>
                <div className="grid grid-cols-7 gap-1.5 text-center">
                  {metrics.weekdayTotals.map((w) => (
                    <div key={w.day} className="bg-[#0B0F14] border border-[#242E3A] rounded-lg py-2 px-1">
                      <p className="text-[10px] text-[#647182]">{w.day}</p>
                      <p className="font-mono tabular-nums text-xs font-semibold text-[#E6EDF3] mt-0.5">{w.count}</p>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            <div className="xl:col-span-7 bg-[#11161D] border border-[#242E3A] rounded-xl overflow-hidden print-surface">
              <div className="px-5 py-3.5 border-b border-[#242E3A]">
                <h2 className="text-sm font-semibold text-[#E6EDF3]">Camera-Wise Traffic Report</h2>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-sm">
                  <thead>
                    <tr className="border-b border-[#242E3A] text-xs font-medium text-[#647182]">
                      <th className="py-2.5 px-5">Camera</th>
                      <th className="py-2.5 px-4 text-right">Total</th>
                      <th className="py-2.5 px-4 text-right">Verified</th>
                      <th className="py-2.5 px-4 text-right">Entry</th>
                      <th className="py-2.5 px-5 text-right">Exit</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#242E3A]">
                    {metrics.byCamera.map((row) => (
                      <tr key={row.name}>
                        <td className="py-2.5 px-5 text-[#E6EDF3]">{row.name}</td>
                        <td className="py-2.5 px-4 text-right font-mono tabular-nums text-[#E6EDF3]">{row.total}</td>
                        <td className="py-2.5 px-4 text-right font-mono tabular-nums text-[#22C55E]">{row.verified}</td>
                        <td className="py-2.5 px-4 text-right font-mono tabular-nums text-[#8B98A8]">{row.entry}</td>
                        <td className="py-2.5 px-5 text-right font-mono tabular-nums text-[#8B98A8]">{row.exit}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
