import { useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { PlateDisplay, StatusText } from '@/src/components/PlateBadge';
import { formatTimestamp } from '@/src/lib/exportUtils';
import type { DetectionRecord, VehicleCategory } from '@/src/types/anpr';

interface VehicleDetectionViewProps {
  detections: DetectionRecord[];
  onInspectDetection: (detection: DetectionRecord) => void;
}

const ALL_CATEGORIES: Array<'All' | VehicleCategory> = [
  'All',
  'Car',
  'Motorcycle',
  'Bus',
  'Truck',
  'Auto-Rickshaw',
  'Other',
];

export function VehicleDetectionView({ detections, onInspectDetection }: VehicleDetectionViewProps) {
  const [categoryFilter, setCategoryFilter] = useState<'All' | VehicleCategory>('All');
  const [directionFilter, setDirectionFilter] = useState<'all' | 'entry' | 'exit' | 'unknown'>('all');

  const filtered = useMemo(() => {
    return detections.filter((d) => {
      if (categoryFilter !== 'All' && d.category !== categoryFilter) return false;
      if (directionFilter !== 'all' && d.direction !== directionFilter) return false;
      return true;
    });
  }, [detections, categoryFilter, directionFilter]);

  const confidenceBuckets = useMemo(() => {
    const buckets = [
      { range: '40-59%', count: 0 },
      { range: '60-74%', count: 0 },
      { range: '75-89%', count: 0 },
      { range: '90-100%', count: 0 },
    ];
    for (const d of filtered) {
      const pct = d.vehicleConfidence * 100;
      if (pct < 60) buckets[0].count += 1;
      else if (pct < 75) buckets[1].count += 1;
      else if (pct < 90) buckets[2].count += 1;
      else buckets[3].count += 1;
    }
    return buckets;
  }, [filtered]);

  const categoryCounts = useMemo(() => {
    const map: Record<string, number> = {};
    for (const d of detections) {
      map[d.category] = (map[d.category] || 0) + 1;
    }
    return map;
  }, [detections]);

  return (
    <div className="space-y-6">
      {/* Category segmented filter bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1 p-1 bg-[#11161D] border border-[#242E3A] rounded-lg">
          {ALL_CATEGORIES.map((cat) => (
            <button
              key={cat}
              onClick={() => setCategoryFilter(cat)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                categoryFilter === cat
                  ? 'bg-[#1C2430] text-[#F59E0B]'
                  : 'text-[#8B98A8] hover:text-[#E6EDF3]'
              }`}
            >
              {cat}
              {cat !== 'All' && (
                <span className="ml-1.5 font-mono tabular-nums text-[#647182]">
                  {categoryCounts[cat] || 0}
                </span>
              )}
            </button>
          ))}
        </div>

        <select
          value={directionFilter}
          onChange={(e) => setDirectionFilter(e.target.value as typeof directionFilter)}
          aria-label="Filter by direction"
          className="bg-[#11161D] border border-[#242E3A] rounded-lg px-3 py-2 text-xs text-[#E6EDF3] focus:outline-none focus:border-[#38BDF8]"
        >
          <option value="all">All directions</option>
          <option value="entry">Entry only</option>
          <option value="exit">Exit only</option>
          <option value="unknown">Undetermined</option>
        </select>
      </div>

      {/* Confidence distribution */}
      <div className="bg-[#11161D] border border-[#242E3A] rounded-xl p-5">
        <div className="flex items-center justify-between gap-4 mb-4">
          <div>
            <h2 className="text-sm font-semibold text-[#E6EDF3]">Detection Confidence Distribution</h2>
            <p className="text-xs text-[#647182] mt-0.5 tabular-nums">
              {filtered.length} filtered detection{filtered.length === 1 ? '' : 's'}
            </p>
          </div>
        </div>
        <div className="h-[190px] w-full">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={confidenceBuckets} margin={{ top: 6, right: 12, left: -18, bottom: 0 }}>
              <CartesianGrid stroke="#1C2430" strokeDasharray="3 3" vertical={false} />
              <XAxis dataKey="range" tick={{ fill: '#8B98A8', fontSize: 11 }} axisLine={false} tickLine={false} />
              <YAxis tick={{ fill: '#647182', fontSize: 11 }} axisLine={false} tickLine={false} allowDecimals={false} />
              <Tooltip
                contentStyle={{
                  backgroundColor: '#161C24',
                  border: '1px solid #242E3A',
                  borderRadius: '8px',
                  color: '#E6EDF3',
                  fontSize: '12px',
                }}
              />
              <Bar dataKey="count" name="Detections" fill="#F59E0B" radius={[4, 4, 0, 0]} maxBarSize={56} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>

      {/* Tracked detections table */}
      <div className="bg-[#11161D] border border-[#242E3A] rounded-xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-[#242E3A] flex items-center justify-between">
          <h2 className="text-sm font-semibold text-[#E6EDF3]">Vehicle Detection Records & Tracking IDs</h2>
          <span className="text-xs text-[#647182]">Click a row to inspect plate crop</span>
        </div>

        {filtered.length === 0 ? (
          <div className="p-8 text-center text-sm text-[#8B98A8]">
            No vehicle detections match the selected filter.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#242E3A] text-xs font-medium text-[#647182]">
                  <th className="py-2.5 px-5">Track ID</th>
                  <th className="py-2.5 px-4">Category</th>
                  <th className="py-2.5 px-4">Plate</th>
                  <th className="py-2.5 px-4">Camera</th>
                  <th className="py-2.5 px-4">Direction</th>
                  <th className="py-2.5 px-4 text-right">Det Conf</th>
                  <th className="py-2.5 px-4 text-right">Box (y1,x1,y2,x2)</th>
                  <th className="py-2.5 px-4">Validation</th>
                  <th className="py-2.5 px-5 text-right">Time</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#242E3A] text-sm">
                {filtered.map((d) => (
                  <tr
                    key={d.id}
                    onClick={() => onInspectDetection(d)}
                    className="hover:bg-[#161C24] transition-colors cursor-pointer"
                  >
                    <td className="py-2.5 px-5 font-mono tabular-nums text-[#38BDF8]">#{d.trackId}</td>
                    <td className="py-2.5 px-4 text-[#E6EDF3] whitespace-nowrap">{d.category}</td>
                    <td className="py-2.5 px-4">
                      <PlateDisplay plateNumber={d.plateNumber} plateFormat={d.plateFormat} compact />
                    </td>
                    <td className="py-2.5 px-4 text-[#8B98A8] whitespace-nowrap">{d.cameraName}</td>
                    <td className="py-2.5 px-4 text-[#8B98A8] capitalize whitespace-nowrap">{d.direction}</td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums text-[#E6EDF3]">
                      {Math.round(d.vehicleConfidence * 100)}%
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums text-xs text-[#647182] whitespace-nowrap">
                      {d.boxYmin},{d.boxXmin},{d.boxYmax},{d.boxXmax}
                    </td>
                    <td className="py-2.5 px-4 whitespace-nowrap">
                      <StatusText status={d.validationStatus} />
                    </td>
                    <td className="py-2.5 px-5 text-right font-mono tabular-nums text-xs text-[#647182] whitespace-nowrap">
                      {formatTimestamp(d.detectedAt)}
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
