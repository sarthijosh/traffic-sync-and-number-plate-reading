import { useMemo } from 'react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { ArrowRight, Camera, Upload, Video } from 'lucide-react';
import { PlateDisplay, StatusText } from '@/src/components/PlateBadge';
import { formatTimestamp, toDate } from '@/src/lib/exportUtils';
import type {
  CameraRecord,
  DetectionRecord,
  NavSection,
  VehicleCategory,
  VehicleRecord,
} from '@/src/types/anpr';

interface OverviewViewProps {
  detections: DetectionRecord[];
  vehicles: VehicleRecord[];
  cameras: CameraRecord[];
  onNavigate: (section: NavSection) => void;
  onOpenUpload: () => void;
  onInspectDetection: (detection: DetectionRecord) => void;
}

const CATEGORIES: VehicleCategory[] = ['Car', 'Motorcycle', 'Bus', 'Truck', 'Auto-Rickshaw'];

export function OverviewView({
  detections,
  vehicles,
  cameras,
  onNavigate,
  onOpenUpload,
  onInspectDetection,
}: OverviewViewProps) {
  const stats = useMemo(() => {
    const byCat: Record<string, number> = {
      Car: 0,
      Motorcycle: 0,
      Bus: 0,
      Truck: 0,
      'Auto-Rickshaw': 0,
      Other: 0,
    };
    let entry = 0;
    let exit = 0;
    let verified = 0;
    let review = 0;
    const hourly = Array.from({ length: 24 }, (_, hour) => ({
      hour: `${String(hour).padStart(2, '0')}:00`,
      count: 0,
    }));

    for (const d of detections) {
      byCat[d.category] = (byCat[d.category] || 0) + 1;
      if (d.direction === 'entry') entry += 1;
      if (d.direction === 'exit') exit += 1;
      if (d.validationStatus === 'verified') verified += 1;
      if (d.validationStatus === 'review') review += 1;
      const dt = toDate(d.detectedAt);
      if (dt) {
        hourly[dt.getHours()].count += 1;
      }
    }

    let peakHour = '—';
    let peakCount = 0;
    for (const h of hourly) {
      if (h.count > peakCount) {
        peakCount = h.count;
        peakHour = h.hour;
      }
    }

    return { byCat, entry, exit, verified, review, hourly, peakHour, peakCount };
  }, [detections]);

  const latestPlates = detections.slice(0, 8);

  return (
    <div className="space-y-6">
      {/* Primary KPI row */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-[#11161D] border border-[#242E3A] rounded-xl p-5">
          <p className="text-xs text-[#8B98A8]">Total Detections</p>
          <p className="font-mono tabular-nums text-3xl font-semibold text-[#E6EDF3] mt-2">
            {detections.length}
          </p>
          <p className="text-xs text-[#647182] mt-2 tabular-nums">
            {vehicles.length} unique vehicles
          </p>
        </div>

        <div className="bg-[#11161D] border border-[#242E3A] rounded-xl p-5">
          <p className="text-xs text-[#8B98A8]">Verified Plates</p>
          <p className="font-mono tabular-nums text-3xl font-semibold text-[#22C55E] mt-2">
            {stats.verified}
          </p>
          <p className="text-xs text-[#647182] mt-2 tabular-nums">
            {stats.review} pending review
          </p>
        </div>

        <div className="bg-[#11161D] border border-[#242E3A] rounded-xl p-5">
          <p className="text-xs text-[#8B98A8]">Traffic Flow</p>
          <p className="font-mono tabular-nums text-3xl font-semibold text-[#38BDF8] mt-2">
            {stats.entry}
            <span className="text-base text-[#647182] font-normal mx-1.5">/</span>
            {stats.exit}
          </p>
          <p className="text-xs text-[#647182] mt-2">Entry · Exit crossings</p>
        </div>

        <div className="bg-[#11161D] border border-[#242E3A] rounded-xl p-5">
          <p className="text-xs text-[#8B98A8]">Peak Hour</p>
          <p className="font-mono tabular-nums text-3xl font-semibold text-[#F59E0B] mt-2">
            {stats.peakHour}
          </p>
          <p className="text-xs text-[#647182] mt-2 tabular-nums">
            {stats.peakCount > 0 ? `${stats.peakCount} vehicles detected` : 'Awaiting detections'}
          </p>
        </div>
      </div>

      {/* Vehicle category strip */}
      <div className="bg-[#11161D] border border-[#242E3A] rounded-xl px-5 py-4 flex flex-wrap items-center justify-between gap-4">
        {CATEGORIES.map((cat) => (
          <div key={cat} className="flex items-baseline gap-2.5 min-w-[110px]">
            <span className="text-xs text-[#8B98A8]">{cat}</span>
            <span className="font-mono tabular-nums text-lg font-semibold text-[#E6EDF3]">
              {stats.byCat[cat] || 0}
            </span>
          </div>
        ))}
        <div className="flex flex-wrap items-center gap-2 ml-auto">
          <button
            onClick={onOpenUpload}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold bg-[#F59E0B] text-[#0B0F14] rounded-lg hover:bg-[#D97706] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Upload className="w-3.5 h-3.5" />
            Upload Video / Image
          </button>
          <button
            onClick={() => onNavigate('live')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium border border-[#242E3A] text-[#E6EDF3] rounded-lg hover:bg-[#161C24] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Video className="w-3.5 h-3.5" />
            Live Monitor
          </button>
        </div>
      </div>

      {detections.length === 0 ? (
        <div className="bg-[#11161D] border border-[#242E3A] rounded-xl p-10 text-center space-y-4">
          <div className="w-11 h-11 rounded-lg bg-[#161C24] border border-[#242E3A] flex items-center justify-center mx-auto text-[#F59E0B]">
            <Camera className="w-5 h-5" />
          </div>
          <div className="space-y-1.5 max-w-md mx-auto">
            <h2 className="text-base font-semibold text-[#E6EDF3]">No vehicle detections recorded yet</h2>
            <p className="text-sm text-[#8B98A8] leading-relaxed">
              Connect your webcam, upload a traffic video clip, or scan a single test photograph to populate real detections, Indian license plates, and analytics.
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
            <button
              onClick={onOpenUpload}
              className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium bg-[#F59E0B] text-[#0B0F14] rounded-lg hover:bg-[#D97706] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Upload className="w-4 h-4" />
              Scan Video or Image
            </button>
            <button
              onClick={() => onNavigate('blueprint')}
              className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium border border-[#242E3A] text-[#E6EDF3] rounded-lg hover:bg-[#161C24] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              View Python Blueprint
            </button>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
          {/* Hourly flow chart */}
          <div className="xl:col-span-7 bg-[#11161D] border border-[#242E3A] rounded-xl p-5 flex flex-col">
            <div className="flex items-center justify-between gap-4 mb-4">
              <div>
                <h2 className="text-sm font-semibold text-[#E6EDF3]">Hourly Traffic Volume</h2>
                <p className="text-xs text-[#647182] mt-0.5">Detected vehicles aggregated across 24 hours</p>
              </div>
              <button
                onClick={() => onNavigate('analytics')}
                className="inline-flex items-center gap-1 text-xs text-[#38BDF8] hover:text-[#7DD3FC] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                Full analytics
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
            <div className="h-[260px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={stats.hourly} margin={{ top: 8, right: 8, left: -18, bottom: 0 }}>
                  <defs>
                    <linearGradient id="trafficFill" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#38BDF8" stopOpacity={0.28} />
                      <stop offset="95%" stopColor="#38BDF8" stopOpacity={0} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid stroke="#1C2430" strokeDasharray="3 3" vertical={false} />
                  <XAxis dataKey="hour" tick={{ fill: '#647182', fontSize: 11 }} axisLine={false} tickLine={false} interval={3} />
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
                  <Area type="monotone" dataKey="count" name="Vehicles" stroke="#38BDF8" strokeWidth={2} fill="url(#trafficFill)" />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          </div>

          {/* Configured Cameras summary */}
          <div className="xl:col-span-5 bg-[#11161D] border border-[#242E3A] rounded-xl p-5 flex flex-col">
            <div className="flex items-center justify-between gap-4 mb-4">
              <div>
                <h2 className="text-sm font-semibold text-[#E6EDF3]">Configured Cameras</h2>
                <p className="text-xs text-[#647182] mt-0.5 tabular-nums">{cameras.length} total sources</p>
              </div>
              <button
                onClick={() => onNavigate('cameras')}
                className="text-xs text-[#38BDF8] hover:text-[#7DD3FC] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                Manage
              </button>
            </div>

            {cameras.length === 0 ? (
              <div className="flex-1 flex flex-col items-center justify-center text-center py-8 border border-dashed border-[#242E3A] rounded-lg px-4">
                <p className="text-sm text-[#8B98A8]">No named cameras saved yet.</p>
                <p className="text-xs text-[#647182] mt-1">Default browser camera works immediately in Live Monitor.</p>
                <button
                  onClick={() => onNavigate('cameras')}
                  className="mt-3 text-xs font-medium text-[#F59E0B] hover:underline cursor-pointer"
                >
                  Add a camera profile
                </button>
              </div>
            ) : (
              <div className="divide-y divide-[#242E3A]">
                {cameras.slice(0, 5).map((cam) => (
                  <div key={cam.id} className="py-3 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-[#E6EDF3] truncate">{cam.name}</p>
                      <p className="text-xs text-[#647182] truncate">
                        {cam.cameraCode} · {cam.location} · {cam.sourceType.toUpperCase()}
                      </p>
                    </div>
                    <span
                      className={`text-xs font-medium shrink-0 ${
                        cam.status === 'active'
                          ? 'text-[#22C55E]'
                          : cam.status === 'edge-only'
                            ? 'text-[#38BDF8]'
                            : 'text-[#8B98A8]'
                      }`}
                    >
                      {cam.status === 'edge-only' ? 'Python edge' : cam.status}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Latest recognized plates table */}
      {latestPlates.length > 0 && (
        <div className="bg-[#11161D] border border-[#242E3A] rounded-xl overflow-hidden">
          <div className="px-5 py-4 border-b border-[#242E3A] flex items-center justify-between gap-4">
            <h2 className="text-sm font-semibold text-[#E6EDF3]">Latest Recognized Plates</h2>
            <button
              onClick={() => onNavigate('plates')}
              className="text-xs text-[#38BDF8] hover:text-[#7DD3FC] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Inspect preprocessing
            </button>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#242E3A] text-xs font-medium text-[#647182]">
                  <th className="py-2.5 px-5">Plate</th>
                  <th className="py-2.5 px-4">Vehicle</th>
                  <th className="py-2.5 px-4">Camera</th>
                  <th className="py-2.5 px-4">Direction</th>
                  <th className="py-2.5 px-4 text-right">OCR Conf</th>
                  <th className="py-2.5 px-4">Status</th>
                  <th className="py-2.5 px-5 text-right">Timestamp</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#242E3A] text-sm">
                {latestPlates.map((det) => (
                  <tr
                    key={det.id}
                    onClick={() => onInspectDetection(det)}
                    className="hover:bg-[#161C24] transition-colors cursor-pointer"
                  >
                    <td className="py-2.5 px-5">
                      <PlateDisplay plateNumber={det.plateNumber} plateFormat={det.plateFormat} compact />
                    </td>
                    <td className="py-2.5 px-4 text-[#E6EDF3] whitespace-nowrap">{det.category}</td>
                    <td className="py-2.5 px-4 text-[#8B98A8] whitespace-nowrap">{det.cameraName}</td>
                    <td className="py-2.5 px-4 text-[#8B98A8] capitalize whitespace-nowrap">{det.direction}</td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums text-[#E6EDF3]">
                      {Math.round(det.ocrConfidence * 100)}%
                    </td>
                    <td className="py-2.5 px-4 whitespace-nowrap">
                      <StatusText status={det.validationStatus} />
                    </td>
                    <td className="py-2.5 px-5 text-right font-mono tabular-nums text-xs text-[#647182] whitespace-nowrap">
                      {formatTimestamp(det.detectedAt)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
