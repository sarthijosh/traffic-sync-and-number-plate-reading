import { Camera, ShieldCheck, BarChart3, Code2 } from 'lucide-react';

interface AuthGateProps {
  onSignIn: () => void;
  signingIn: boolean;
  error: string | null;
}

export function AuthGate({ onSignIn, signingIn, error }: AuthGateProps) {
  return (
    <div className="min-h-screen bg-[#0B0F14] text-[#E6EDF3] flex flex-col">
      <header className="flex items-center justify-between gap-8 px-6 md:px-10 py-5 border-b border-[#242E3A]">
        <span className="font-display text-lg font-semibold tracking-tight text-[#E6EDF3] whitespace-nowrap shrink-0">
          VahanSight ANPR
        </span>
        <div className="flex items-center gap-6 text-sm text-[#8B98A8]">
          <span className="hidden sm:inline whitespace-nowrap shrink-0">Indian Traffic Monitoring</span>
          <span className="hidden sm:inline text-[#324052]" aria-hidden="true">·</span>
          <span className="hidden sm:inline whitespace-nowrap shrink-0">Plate Recognition & Analytics</span>
        </div>
        <button
          onClick={onSignIn}
          disabled={signingIn}
          className="px-4 py-2 text-sm font-medium bg-[#F59E0B] text-[#0B0F14] rounded-lg hover:bg-[#D97706] disabled:opacity-60 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          {signingIn ? 'Signing in...' : 'Sign In'}
        </button>
      </header>

      <main className="flex-1 flex items-center justify-center px-6 py-12">
        <div className="max-w-5xl w-full grid grid-cols-1 lg:grid-cols-12 gap-10 items-stretch">
          <div className="lg:col-span-7 flex flex-col justify-center space-y-6">
            <p className="text-xs font-medium tracking-wide text-[#F59E0B]">
              Real-Time Command Center · India HSRP & BH Ready
            </p>
            <h1 className="font-display text-3xl sm:text-4xl lg:text-[42px] font-semibold leading-[1.15] text-[#E6EDF3] text-balance">
              Traffic monitoring and automatic license plate recognition.
            </h1>
            <p className="text-[15px] text-[#8B98A8] leading-relaxed max-w-[60ch]">
              Analyze live webcam streams or uploaded traffic footage with real vehicle detection, persistent tracking IDs, four-stage plate preprocessing, Indian registration validation, cloud history, and analytics reports.
            </p>

            <div className="flex flex-wrap items-center gap-4 pt-2">
              <button
                onClick={onSignIn}
                disabled={signingIn}
                className="px-5 py-2.5 text-sm font-semibold bg-[#F59E0B] text-[#0B0F14] rounded-lg hover:bg-[#D97706] disabled:opacity-60 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                {signingIn ? 'Connecting Google Account...' : 'Sign in with Google'}
              </button>
              <span className="text-xs text-[#647182]">
                Private operator workspace · Cloud Firestore sync
              </span>
            </div>

            {error && (
              <div className="text-sm text-[#FCA5A5] bg-[#EF4444]/10 border border-[#EF4444]/30 rounded-lg px-4 py-3 max-w-xl">
                {error}
              </div>
            )}
          </div>

          <div className="lg:col-span-5 bg-[#11161D] border border-[#242E3A] rounded-xl p-6 flex flex-col justify-between gap-6">
            <div className="space-y-5">
              <div className="flex items-start gap-3.5">
                <Camera className="w-5 h-5 text-[#F59E0B] mt-0.5 shrink-0" />
                <div>
                  <h2 className="text-sm font-semibold text-[#E6EDF3]">Live Webcam & Video ANPR</h2>
                  <p className="text-xs text-[#8B98A8] mt-1 leading-relaxed">
                    Multi-vehicle bounding boxes, persistent track IDs, and draggable entry/exit counting zones.
                  </p>
                </div>
              </div>

              <div className="border-t border-[#242E3A] pt-5 flex items-start gap-3.5">
                <ShieldCheck className="w-5 h-5 text-[#38BDF8] mt-0.5 shrink-0" />
                <div>
                  <h2 className="text-sm font-semibold text-[#E6EDF3]">Indian Plate Validation</h2>
                  <p className="text-xs text-[#8B98A8] mt-1 leading-relaxed">
                    Supports State HSRP, Bharat (BH) series, commercial yellow, EV green, temporary, and legacy formats with operator review.
                  </p>
                </div>
              </div>

              <div className="border-t border-[#242E3A] pt-5 flex items-start gap-3.5">
                <BarChart3 className="w-5 h-5 text-[#22C55E] mt-0.5 shrink-0" />
                <div>
                  <h2 className="text-sm font-semibold text-[#E6EDF3]">Analytics, Audit & Exports</h2>
                  <p className="text-xs text-[#8B98A8] mt-1 leading-relaxed">
                    Hourly volume, peak hours, vehicle mix, CSV exports, printable PDF reports, and retention cleanup.
                  </p>
                </div>
              </div>

              <div className="border-t border-[#242E3A] pt-5 flex items-start gap-3.5">
                <Code2 className="w-5 h-5 text-[#8B98A8] mt-0.5 shrink-0" />
                <div>
                  <h2 className="text-sm font-semibold text-[#E6EDF3]">Python YOLOv8 Blueprint</h2>
                  <p className="text-xs text-[#8B98A8] mt-1 leading-relaxed">
                    Downloadable YOLOv8, ByteTrack, EasyOCR, FastAPI, SQLite, and Streamlit deployment modules.
                  </p>
                </div>
              </div>
            </div>

            <div className="border-t border-[#242E3A] pt-4 text-xs text-[#647182] flex items-center justify-between">
              <span>Operator access required</span>
              <span className="plate-mono text-[#8B98A8]">GJ01 · MH12 · DL8C</span>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}
