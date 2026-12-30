import React, { useEffect, useState } from 'react';
import { onAuthStateChanged, signInWithPopup, signOut, type User } from 'firebase/auth';
import {
  collection,
  doc,
  limit,
  onSnapshot,
  orderBy,
  query,
} from 'firebase/firestore';
import {
  BarChart3,
  Camera,
  Car,
  Code2,
  History,
  LayoutDashboard,
  LogOut,
  Menu,
  ScanLine,
  ScrollText,
  Settings,
  Video,
  X,
} from 'lucide-react';
import { auth, db, googleProvider, handleFirestoreError, OperationType } from '@/src/lib/firebase';
import { DEFAULT_SETTINGS, ensureOperatorProfileAndDefaults } from '@/src/lib/firestoreRepo';
import { AuthGate } from '@/src/components/AuthGate';
import { ErrorBoundary } from '@/src/components/ErrorBoundary';
import { OverviewView } from '@/src/views/OverviewView';
import { LiveMonitorView } from '@/src/views/LiveMonitorView';
import { VehicleDetectionView } from '@/src/views/VehicleDetectionView';
import { PlateRecognitionView } from '@/src/views/PlateRecognitionView';
import { VehicleHistoryView } from '@/src/views/VehicleHistoryView';
import { AnalyticsView } from '@/src/views/AnalyticsView';
import { CameraManagementView } from '@/src/views/CameraManagementView';
import { DetectionLogsView } from '@/src/views/DetectionLogsView';
import { SettingsView } from '@/src/views/SettingsView';
import { PythonBlueprintView } from '@/src/views/PythonBlueprintView';
import type {
  AuditLogRecord,
  CameraRecord,
  DetectionRecord,
  EvalCaseRecord,
  NavSection,
  SystemSettingsRecord,
  VehicleRecord,
  WatchlistEntry,
} from '@/src/types/anpr';

interface NavItem {
  id: NavSection;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}

const NAV_ITEMS: NavItem[] = [
  { id: 'overview', label: 'Dashboard Overview', icon: LayoutDashboard },
  { id: 'live', label: 'Live Monitoring', icon: Video },
  { id: 'vehicles', label: 'Vehicle Detection', icon: Car },
  { id: 'plates', label: 'License Plates', icon: ScanLine },
  { id: 'history', label: 'Vehicle History', icon: History },
  { id: 'analytics', label: 'Traffic Analytics', icon: BarChart3 },
  { id: 'cameras', label: 'Camera Management', icon: Camera },
  { id: 'logs', label: 'Detection Logs', icon: ScrollText },
  { id: 'settings', label: 'System Settings', icon: Settings },
  { id: 'blueprint', label: 'Python Blueprint', icon: Code2 },
];

const SECTION_TITLES: Record<NavSection, string> = {
  overview: 'Dashboard Overview',
  live: 'Live Camera Monitoring',
  vehicles: 'Vehicle Detection',
  plates: 'License Plate Recognition',
  history: 'Vehicle History',
  analytics: 'Traffic Analytics',
  cameras: 'Camera Management',
  logs: 'Detection Logs',
  settings: 'System Settings',
  blueprint: 'Python Architecture Blueprint',
};

function CommandCenterApp() {
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [signingIn, setSigningIn] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  const [activeNav, setActiveNav] = useState<NavSection>('overview');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [cameras, setCameras] = useState<CameraRecord[]>([]);
  const [vehicles, setVehicles] = useState<VehicleRecord[]>([]);
  const [detections, setDetections] = useState<DetectionRecord[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogRecord[]>([]);
  const [evalCases, setEvalCases] = useState<EvalCaseRecord[]>([]);
  const [watchlist, setWatchlist] = useState<WatchlistEntry[]>([]);
  const [settings, setSettings] =
    useState<Omit<SystemSettingsRecord, 'ownerId' | 'updatedAt'>>(DEFAULT_SETTINGS);
  const [selectedDetection, setSelectedDetection] = useState<DetectionRecord | null>(null);
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const [uploadSignal, setUploadSignal] = useState(0);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (nextUser) => {
      setUser(nextUser);
      setAuthReady(true);
      if (nextUser) {
        void ensureOperatorProfileAndDefaults(nextUser).catch((err) => {
          console.error('Profile bootstrap warning:', err);
        });
      }
    });
    return unsub;
  }, []);

  const uid = user?.uid;

  // Bounded live listeners gated on authReady && uid
  useEffect(() => {
    if (!authReady || !uid) {
      setCameras([]);
      setVehicles([]);
      setDetections([]);
      setAuditLogs([]);
      setEvalCases([]);
      setWatchlist([]);
      return;
    }

    const camPath = `users/${uid}/cameras`;
    const unsubCams = onSnapshot(
      query(collection(db, 'users', uid, 'cameras'), orderBy('createdAt', 'desc'), limit(50)),
      (snap) => {
        setCameras(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<CameraRecord, 'id'>) })));
      },
      (err) => handleFirestoreError(err, OperationType.LIST, camPath),
    );

    const vehPath = `users/${uid}/vehicles`;
    const unsubVehs = onSnapshot(
      query(collection(db, 'users', uid, 'vehicles'), orderBy('lastSeenAt', 'desc'), limit(200)),
      (snap) => {
        setVehicles(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<VehicleRecord, 'id'>) })));
      },
      (err) => handleFirestoreError(err, OperationType.LIST, vehPath),
    );

    const detPath = `users/${uid}/detections`;
    const unsubDets = onSnapshot(
      query(collection(db, 'users', uid, 'detections'), orderBy('detectedAt', 'desc'), limit(250)),
      (snap) => {
        setDetections(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<DetectionRecord, 'id'>) })));
      },
      (err) => handleFirestoreError(err, OperationType.LIST, detPath),
    );

    const logPath = `users/${uid}/auditLogs`;
    const unsubLogs = onSnapshot(
      query(collection(db, 'users', uid, 'auditLogs'), orderBy('createdAt', 'desc'), limit(120)),
      (snap) => {
        setAuditLogs(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<AuditLogRecord, 'id'>) })));
      },
      (err) => handleFirestoreError(err, OperationType.LIST, logPath),
    );

    const evalPath = `users/${uid}/evalCases`;
    const unsubEvals = onSnapshot(
      query(collection(db, 'users', uid, 'evalCases'), orderBy('createdAt', 'desc'), limit(100)),
      (snap) => {
        setEvalCases(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<EvalCaseRecord, 'id'>) })));
      },
      (err) => handleFirestoreError(err, OperationType.LIST, evalPath),
    );

    const wlPath = `users/${uid}/watchlist`;
    const unsubWatchlist = onSnapshot(
      query(collection(db, 'users', uid, 'watchlist'), orderBy('createdAt', 'desc'), limit(200)),
      (snap) => {
        setWatchlist(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<WatchlistEntry, 'id'>) })));
      },
      (err) => handleFirestoreError(err, OperationType.LIST, wlPath),
    );

    const settingsPath = `users/${uid}/settings/default`;
    const unsubSettings = onSnapshot(
      doc(db, 'users', uid, 'settings', 'default'),
      (snap) => {
        if (snap.exists()) {
          const data = snap.data() as SystemSettingsRecord;
          setSettings({
            detectionThreshold: data.detectionThreshold ?? DEFAULT_SETTINGS.detectionThreshold,
            ocrThreshold: data.ocrThreshold ?? DEFAULT_SETTINGS.ocrThreshold,
            duplicateCooldownSec: data.duplicateCooldownSec ?? DEFAULT_SETTINGS.duplicateCooldownSec,
            frameSkipIntervalSec: data.frameSkipIntervalSec ?? DEFAULT_SETTINGS.frameSkipIntervalSec,
            processingWidth: data.processingWidth ?? DEFAULT_SETTINGS.processingWidth,
            retentionDays: data.retentionDays ?? DEFAULT_SETTINGS.retentionDays,
            defaultPreprocessMode: data.defaultPreprocessMode ?? DEFAULT_SETTINGS.defaultPreprocessMode,
            saveUnverifiedPlates: data.saveUnverifiedPlates ?? DEFAULT_SETTINGS.saveUnverifiedPlates,
          });
        }
      },
      (err) => handleFirestoreError(err, OperationType.GET, settingsPath),
    );

    return () => {
      unsubCams();
      unsubVehs();
      unsubDets();
      unsubLogs();
      unsubEvals();
      unsubWatchlist();
      unsubSettings();
    };
  }, [authReady, uid]);

  const showToast = (msg: string) => {
    setToastMsg(msg);
    window.setTimeout(() => setToastMsg((prev) => (prev === msg ? null : prev)), 2600);
  };

  const handleSignIn = async () => {
    setSigningIn(true);
    setAuthError(null);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Unable to complete Google sign-in.');
    } finally {
      setSigningIn(false);
    }
  };

  const handleSignOut = async () => {
    await signOut(auth);
  };

  const handleInspectDetection = (det: DetectionRecord) => {
    setSelectedDetection(det);
    setActiveNav('plates');
  };

  if (!authReady) {
    return (
      <div className="min-h-screen bg-[#0B0F14] flex items-center justify-center text-sm text-[#8B98A8]">
        Loading VahanSight ANPR...
      </div>
    );
  }

  if (!user || !uid) {
    return <AuthGate onSignIn={() => void handleSignIn()} signingIn={signingIn} error={authError} />;
  }

  return (
    <div className="min-h-screen bg-[#0B0F14] text-[#E6EDF3] flex">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex flex-col w-64 shrink-0 bg-[#11161D] border-r border-[#242E3A] sticky top-0 h-screen no-print">
        <div className="h-16 px-6 flex items-center border-b border-[#242E3A]">
          <span className="font-display text-base font-semibold tracking-tight text-[#E6EDF3] whitespace-nowrap">
            VahanSight ANPR
          </span>
        </div>

        <nav className="flex-1 overflow-y-auto py-4 px-3 space-y-0.5" aria-label="Primary navigation">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeNav === item.id;
            return (
              <button
                key={item.id}
                onClick={() => setActiveNav(item.id)}
                className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-[13px] font-medium transition-colors whitespace-nowrap cursor-pointer ${
                  active
                    ? 'bg-[#1C2430] text-[#F59E0B]'
                    : 'text-[#8B98A8] hover:text-[#E6EDF3] hover:bg-[#161C24]'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-[#242E3A] space-y-3">
          <div className="min-w-0">
            <p className="text-xs font-medium text-[#E6EDF3] truncate">
              {user.displayName || 'Traffic Operator'}
            </p>
            <p className="text-[11px] text-[#647182] truncate">{user.email}</p>
          </div>
          <button
            onClick={() => void handleSignOut()}
            className="w-full inline-flex items-center justify-center gap-2 px-3 py-2 text-xs font-medium border border-[#242E3A] text-[#8B98A8] rounded-lg hover:text-[#E6EDF3] hover:bg-[#161C24] transition-colors cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            Sign Out
          </button>
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex no-print">
          <div
            className="fixed inset-0 bg-black/60"
            onClick={() => setMobileMenuOpen(false)}
            aria-hidden="true"
          />
          <aside className="relative z-10 w-64 max-w-[82vw] bg-[#11161D] border-r border-[#242E3A] flex flex-col h-full">
            <div className="h-16 px-5 flex items-center justify-between border-b border-[#242E3A]">
              <span className="font-display text-base font-semibold text-[#E6EDF3]">VahanSight ANPR</span>
              <button
                onClick={() => setMobileMenuOpen(false)}
                className="p-1.5 text-[#8B98A8] hover:text-[#E6EDF3]"
                aria-label="Close navigation"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <nav className="flex-1 overflow-y-auto py-3 px-3 space-y-0.5">
              {NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                const active = activeNav === item.id;
                return (
                  <button
                    key={item.id}
                    onClick={() => {
                      setActiveNav(item.id);
                      setMobileMenuOpen(false);
                    }}
                    className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-[13px] font-medium transition-colors ${
                      active
                        ? 'bg-[#1C2430] text-[#F59E0B]'
                        : 'text-[#8B98A8] hover:text-[#E6EDF3] hover:bg-[#161C24]'
                    }`}
                  >
                    <Icon className="w-4 h-4 shrink-0" />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </nav>
            <div className="p-4 border-t border-[#242E3A]">
              <button
                onClick={() => void handleSignOut()}
                className="w-full inline-flex items-center justify-center gap-2 px-3 py-2 text-xs font-medium border border-[#242E3A] text-[#8B98A8] rounded-lg"
              >
                <LogOut className="w-3.5 h-3.5" />
                Sign Out
              </button>
            </div>
          </aside>
        </div>
      )}

      {/* Main Content Shell */}
      <div className="flex-1 flex flex-col min-w-0">
        <header className="h-16 px-4 sm:px-6 lg:px-8 border-b border-[#242E3A] bg-[#0B0F14]/95 backdrop-blur-sm sticky top-0 z-20 flex items-center justify-between gap-4 no-print">
          <div className="flex items-center gap-3 min-w-0">
            <button
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-2 -ml-2 text-[#8B98A8] hover:text-[#E6EDF3]"
              aria-label="Open menu"
            >
              <Menu className="w-5 h-5" />
            </button>
            <h1 className="font-display text-base sm:text-lg font-semibold text-[#E6EDF3] truncate">
              {SECTION_TITLES[activeNav]}
            </h1>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <button
              onClick={() => {
                setActiveNav('live');
                setUploadSignal((n) => n + 1);
              }}
              className="px-3.5 py-2 text-xs font-semibold bg-[#F59E0B] text-[#0B0F14] rounded-lg hover:bg-[#D97706] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Upload Video / Image
            </button>
          </div>
        </header>

        <main className="flex-1 px-4 sm:px-6 lg:px-8 py-6 max-w-[1440px] w-full mx-auto">
          {activeNav === 'overview' && (
            <OverviewView
              detections={detections}
              vehicles={vehicles}
              cameras={cameras}
              onNavigate={setActiveNav}
              onOpenUpload={() => {
                setActiveNav('live');
                setUploadSignal((n) => n + 1);
              }}
              onInspectDetection={handleInspectDetection}
            />
          )}

          {activeNav === 'live' && (
            <LiveMonitorView
              uid={uid}
              cameras={cameras}
              settings={settings}
              watchlist={watchlist}
              uploadTrigger={uploadSignal}
              onDetectionSaved={() => showToast('Detection saved to cloud history.')}
            />
          )}

          {activeNav === 'vehicles' && (
            <VehicleDetectionView
              detections={detections}
              onInspectDetection={handleInspectDetection}
            />
          )}

          {activeNav === 'plates' && (
            <PlateRecognitionView
              uid={uid}
              detections={detections}
              selectedDetection={selectedDetection}
              onSelectDetection={setSelectedDetection}
              ocrThreshold={settings.ocrThreshold}
              onPlateUpdated={() => showToast('Plate correction saved & logged.')}
            />
          )}

          {activeNav === 'history' && (
            <VehicleHistoryView
              uid={uid}
              vehicles={vehicles}
              detections={detections}
              watchlist={watchlist}
              onInspectDetection={handleInspectDetection}
              onWatchlistChanged={(msg) => showToast(msg)}
            />
          )}

          {activeNav === 'analytics' && (
            <AnalyticsView detections={detections} cameras={cameras} />
          )}

          {activeNav === 'cameras' && (
            <CameraManagementView
              uid={uid}
              cameras={cameras}
              onChanged={() => showToast('Camera directory updated.')}
            />
          )}

          {activeNav === 'logs' && (
            <DetectionLogsView
              detections={detections}
              auditLogs={auditLogs}
              cameras={cameras}
              onInspectDetection={handleInspectDetection}
            />
          )}

          {activeNav === 'settings' && (
            <SettingsView
              uid={uid}
              settings={settings}
              evalCases={evalCases}
              cameras={cameras}
              vehicles={vehicles}
              detections={detections}
              watchlist={watchlist}
              onSettingsSaved={(next) => {
                setSettings(next);
                showToast('System settings updated.');
              }}
              onDataPurged={() => showToast('Retention cleanup completed.')}
            />
          )}

          {activeNav === 'blueprint' && <PythonBlueprintView />}
        </main>
      </div>

      {/* Subtle transient toast */}
      {toastMsg && (
        <div
          role="status"
          className="fixed bottom-5 right-5 z-50 bg-[#161C24] border border-[#324052] text-[#E6EDF3] text-xs font-medium px-4 py-2.5 rounded-lg shadow-lg no-print"
        >
          {toastMsg}
        </div>
      )}
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <CommandCenterApp />
    </ErrorBoundary>
  );
}
