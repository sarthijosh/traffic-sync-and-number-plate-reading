import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Camera,
  CameraOff,
  Pause,
  Play,
  Scan,
  Upload,
  AlertCircle,
  CheckCircle2,
  RotateCcw,
  Volume2,
  VolumeX,
  MoveVertical,
  Zap,
  Activity,
  ChevronLeft,
  ChevronRight,
  Download,
  ShieldAlert,
  Crosshair,
  Sparkles,
  Bell,
  BellOff,
  X,
  Pentagon,
  SplitSquareVertical,
  Trash2,
} from 'lucide-react';
import { cropNormalizedRegion, enhanceCropForOcr } from '@/src/lib/imagePreprocess';
import { playWatchlistChime } from '@/src/lib/alerts';
import { DEFAULT_ROI_POLYGON, loadZoneConfig, saveZoneConfig } from '@/src/lib/geometry';
import { loadRealtimeDetector, detectVehiclesLocal, getLoadedBackend } from '@/src/lib/realtimeDetector';
import { VehicleTracker } from '@/src/lib/tracker';
import { saveLocalCrop } from '@/src/lib/indexedDb';
import { createAuditLog, logEvaluationCase, saveDetectionAtomic } from '@/src/lib/firestoreRepo';
import { PlateDisplay, StatusText } from '@/src/components/PlateBadge';
import type {
  ActiveTrackOverlay,
  AnalyzeApiResponse,
  CameraRecord,
  DirectionMode,
  NormalizedPoint,
  ReadPlatesBatchApiResponse,
  SystemSettingsRecord,
  VehicleCategory,
  WatchlistEntry,
  WatchlistListType,
} from '@/src/types/anpr';

type InputMode = 'webcam' | 'video' | 'image';

interface ActiveAlertState {
  plate: string;
  listType: WatchlistListType;
  label: string;
  reason: string;
  atMs: number;
}

interface TimelineMarker {
  timeSec: number;
  plate: string;
  category: string;
  isAlert: boolean;
}

interface LiveMonitorViewProps {
  uid: string;
  cameras: CameraRecord[];
  watchlist?: WatchlistEntry[];
  settings: Omit<SystemSettingsRecord, 'ownerId' | 'updatedAt'>;
  uploadTrigger?: number;
  onDetectionSaved: () => void;
}

const MAX_VIDEO_BYTES = 500 * 1024 * 1024;
const MAX_IMAGE_BYTES = 12 * 1024 * 1024;

export function LiveMonitorView({
  uid,
  cameras,
  watchlist = [],
  settings,
  uploadTrigger = 0,
  onDetectionSaved,
}: LiveMonitorViewProps) {
  const [inputMode, setInputMode] = useState<InputMode>('video');
  const [selectedCameraId, setSelectedCameraId] = useState<string>('default-browser');
  const [entryLineY, setEntryLineY] = useState<number>(0.62);
  const [exitLineY, setExitLineY] = useState<number>(0.42);
  const [dualLineEnabled, setDualLineEnabled] = useState<boolean>(false);
  const [roiEnabled, setRoiEnabled] = useState<boolean>(false);
  const [roiPolygon, setRoiPolygon] = useState<NormalizedPoint[]>(DEFAULT_ROI_POLYGON);
  const [zoneEditMode, setZoneEditMode] = useState<'none' | 'entry' | 'exit' | 'roi'>('none');
  const [directionMode, setDirectionMode] = useState<DirectionMode>('top-to-bottom-entry');
  const [cameraActive, setCameraActive] = useState(false);
  const [autoDetect, setAutoDetect] = useState(false);
  const [analyzing, setAnalyzing] = useState(false);
  const [videoUrl, setVideoUrl] = useState<string | null>(null);
  const [imageUrl, setImageUrl] = useState<string | null>(null);
  const [mediaFileName, setMediaFileName] = useState<string>('');
  const [overlays, setOverlays] = useState<ActiveTrackOverlay[]>([]);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [statusNote, setStatusNote] = useState<string | null>(null);
  const [lastLatencyMs, setLastLatencyMs] = useState<number | null>(null);
  const [lighting, setLighting] = useState<string>('');
  const [savedCount, setSavedCount] = useState<number>(0);
  const [framesAnalyzed, setFramesAnalyzed] = useState<number>(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [videoTime, setVideoTime] = useState(0);
  const [videoDuration, setVideoDuration] = useState(0);
  const [isMuted, setIsMuted] = useState(true);
  const [playbackRate, setPlaybackRate] = useState(1);
  const adjustingZone = zoneEditMode !== 'none';
  const setAdjustingZone = (val: boolean | ((prev: boolean) => boolean)) => {
    setZoneEditMode((prev) => {
      const next = typeof val === 'function' ? val(prev !== 'none') : val;
      return next ? 'entry' : 'none';
    });
  };
  const [isDragOver, setIsDragOver] = useState(false);
  const [fastMode, setFastMode] = useState(true);
  const [liveTracking, setLiveTracking] = useState(true);
  const [liveOcrEnabled, setLiveOcrEnabled] = useState(true);
  const [zoneOnlyOcr, setZoneOnlyOcr] = useState(true);
  const [enhanceDarkCrops, setEnhanceDarkCrops] = useState(true);
  const [soundAlertsEnabled, setSoundAlertsEnabled] = useState(true);
  const [activeAlert, setActiveAlert] = useState<ActiveAlertState | null>(null);
  const [timelineMarkers, setTimelineMarkers] = useState<TimelineMarker[]>([]);
  const [trackerState, setTrackerState] = useState<'idle' | 'loading' | 'ready' | 'error'>('idle');
  const [trackerError, setTrackerError] = useState<string | null>(null);
  const [liveFps, setLiveFps] = useState<number>(0);
  const [zoneCounts, setZoneCounts] = useState<{ entry: number; exit: number }>({ entry: 0, exit: 0 });
  const [ocrActiveCount, setOcrActiveCount] = useState<number>(0);
  const [ocrCooldownSec, setOcrCooldownSec] = useState<number>(0);
  const lastUploadTriggerRef = useRef<number>(uploadTrigger);

  // Ground-truth quick evaluation fields
  const [gtPlate, setGtPlate] = useState('');
  const [gtCategory, setGtCategory] = useState<VehicleCategory>('Car');
  const [evalSavedMsg, setEvalSavedMsg] = useState<string | null>(null);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const imageRef = useRef<HTMLImageElement | null>(null);
  const overlayCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const captureCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const localModelRef = useRef<Awaited<ReturnType<typeof loadRealtimeDetector>> | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const trackerRef = useRef<VehicleTracker>(new VehicleTracker());
  const inFlightRef = useRef<boolean>(false);
  const ocrInFlightRef = useRef<boolean>(false);
  const isScrubbingRef = useRef<boolean>(false);
  const nextOcrAllowedAtRef = useRef<number>(0);
  const ocrCooldownUntilRef = useRef<number>(0);
  const ocrErrorShownRef = useRef<boolean>(false);
  const cooldownMapRef = useRef<Map<string, number>>(new Map());
  const alertedKeysRef = useRef<Set<string>>(new Set());
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const draggingLineRef = useRef<boolean>(false);
  const draggingVertexIdxRef = useRef<number | null>(null);
  const lastHudSyncRef = useRef<number>(0);
  const zoneLoadedForRef = useRef<string>('');
  const browserCameras = cameras.filter((c) => c.sourceType !== 'rtsp');
  const activeCamera = browserCameras.find((c) => c.id === selectedCameraId);
  const activeCameraName = activeCamera?.name || (inputMode === 'webcam' ? 'Browser Webcam' : 'Uploaded Media');
  const activeCameraId = activeCamera?.id || (inputMode === 'webcam' ? 'CAM_WEBCAM' : 'CAM_UPLOAD');

  // Restore saved ROI polygon & dual counting line config when switching camera profiles
  useEffect(() => {
    const saved = loadZoneConfig(activeCameraId, activeCamera?.entryLineY ?? 0.62, activeCamera?.directionMode ?? 'top-to-bottom-entry');
    setEntryLineY(saved.entryLineY);
    setExitLineY(saved.exitLineY);
    setDualLineEnabled(saved.dualLineEnabled);
    setDirectionMode(saved.directionMode);
    setRoiPolygon(saved.roiPolygon);
    setRoiEnabled(saved.roiEnabled);
    zoneLoadedForRef.current = activeCameraId;
  }, [activeCameraId, activeCamera?.entryLineY, activeCamera?.directionMode]);

  // Persist ROI polygon & dual counting line changes per camera profile
  useEffect(() => {
    if (zoneLoadedForRef.current !== activeCameraId) return;
    saveZoneConfig(activeCameraId, {
      entryLineY,
      exitLineY,
      dualLineEnabled,
      directionMode,
      roiPolygon,
      roiEnabled,
    });
  }, [activeCameraId, entryLineY, exitLineY, dualLineEnabled, directionMode, roiPolygon, roiEnabled]);

  const watchlistMap = useMemo(() => {
    const map = new Map<string, WatchlistEntry>();
    for (const entry of watchlist) {
      if (entry.normalizedPlate) {
        map.set(entry.normalizedPlate.toUpperCase().replace(/[^A-Z0-9]/g, ''), entry);
      }
    }
    return map;
  }, [watchlist]);

  const liveConfigRef = useRef({
    entryLineY,
    exitLineY,
    dualLineEnabled,
    roiEnabled,
    roiPolygon,
    zoneEditMode,
    directionMode,
    detectionThreshold: settings.detectionThreshold,
    ocrThreshold: settings.ocrThreshold,
    duplicateCooldownSec: settings.duplicateCooldownSec,
    saveUnverifiedPlates: settings.saveUnverifiedPlates,
    liveOcrEnabled,
    zoneOnlyOcr,
    enhanceDarkCrops,
    soundAlertsEnabled,
    playbackRate,
    watchlistMap,
    activeCameraId,
    activeCameraName,
    uid,
  });

  const stopWebcam = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setCameraActive(false);
    setAutoDetect(false);
  }, []);

  const videoUrlRef = useRef<string | null>(null);
  const imageUrlRef = useRef<string | null>(null);

  useEffect(() => {
    videoUrlRef.current = videoUrl;
  }, [videoUrl]);

  useEffect(() => {
    imageUrlRef.current = imageUrl;
  }, [imageUrl]);

  useEffect(() => {
    return () => {
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
        streamRef.current = null;
      }
      if (videoUrlRef.current) URL.revokeObjectURL(videoUrlRef.current);
      if (imageUrlRef.current) URL.revokeObjectURL(imageUrlRef.current);
    };
  }, []);

  // Keep live loop config fresh without restarting requestAnimationFrame
  useEffect(() => {
    liveConfigRef.current = {
      entryLineY,
      exitLineY,
      dualLineEnabled,
      roiEnabled,
      roiPolygon,
      zoneEditMode,
      directionMode,
      detectionThreshold: settings.detectionThreshold,
      ocrThreshold: settings.ocrThreshold,
      duplicateCooldownSec: settings.duplicateCooldownSec,
      saveUnverifiedPlates: settings.saveUnverifiedPlates,
      liveOcrEnabled,
      zoneOnlyOcr,
      enhanceDarkCrops,
      soundAlertsEnabled,
      playbackRate,
      watchlistMap,
      activeCameraId,
      activeCameraName,
      uid,
    };
  }, [
    entryLineY,
    exitLineY,
    dualLineEnabled,
    roiEnabled,
    roiPolygon,
    zoneEditMode,
    directionMode,
    settings.detectionThreshold,
    settings.ocrThreshold,
    settings.duplicateCooldownSec,
    settings.saveUnverifiedPlates,
    liveOcrEnabled,
    zoneOnlyOcr,
    enhanceDarkCrops,
    soundAlertsEnabled,
    playbackRate,
    watchlistMap,
    activeCameraId,
    activeCameraName,
    uid,
  ]);

  const recordTimelineMarker = useCallback((timeSec: number, plate: string, category: string, isAlert: boolean) => {
    if (!Number.isFinite(timeSec) || timeSec < 0) return;
    setTimelineMarkers((prev) => {
      const cleanPlate = plate || category;
      const isDuplicate = prev.some(
        (m) => m.plate === cleanPlate && Math.abs(m.timeSec - timeSec) < 2 && m.isAlert === isAlert,
      );
      if (isDuplicate) return prev;
      return [...prev.slice(-119), { timeSec, plate: cleanPlate, category, isAlert }];
    });
  }, []);

  const handleWatchlistHit = useCallback(
    (item: ActiveTrackOverlay, timeSec?: number) => {
      if (!item.plateNormalized) return null;
      const cfg = liveConfigRef.current;
      const entry = cfg.watchlistMap.get(item.plateNormalized.toUpperCase().replace(/[^A-Z0-9]/g, ''));
      if (!entry) return null;

      item.watchlistMatch = {
        listType: entry.listType,
        label: entry.label,
        reason: entry.reason,
      };

      const alertKey = `${cfg.activeCameraId}::${entry.normalizedPlate}`;
      if (!alertedKeysRef.current.has(alertKey)) {
        alertedKeysRef.current.add(alertKey);
        setActiveAlert({
          plate: entry.normalizedPlate,
          listType: entry.listType,
          label: entry.label,
          reason: entry.reason,
          atMs: Date.now(),
        });
        if (entry.alertEnabled && cfg.soundAlertsEnabled) {
          playWatchlistChime(entry.listType);
        }
        void createAuditLog(
          cfg.uid,
          'watchlist_alert',
          `[${entry.listType.toUpperCase()}] ${entry.normalizedPlate} matched "${entry.label}" on ${cfg.activeCameraName}`,
          entry.id,
        ).catch(() => {});
      }

      if (typeof timeSec === 'number') {
        recordTimelineMarker(timeSec, entry.normalizedPlate, item.category, true);
      }
      return entry;
    },
    [recordTimelineMarker],
  );

  const ensureLocalDetector = useCallback(async () => {
    if (localModelRef.current) return localModelRef.current;
    setTrackerState('loading');
    setTrackerError(null);
    try {
      const model = await loadRealtimeDetector();
      localModelRef.current = model;
      setTrackerState('ready');
      return model;
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to load in-browser detector.';
      setTrackerState('error');
      setTrackerError(msg);
      return null;
    }
  }, []);

  // Draw bounding boxes, track IDs, plates, and entry/exit line onto overlay canvas
  const drawOverlay = useCallback(
    (items: ActiveTrackOverlay[], naturalW: number, naturalH: number) => {
      const canvas = overlayCanvasRef.current;
      if (!canvas) return;
      const targetW = naturalW || 960;
      const targetH = naturalH || 540;
      // Avoid reallocating the GPU canvas buffer when dimensions are unchanged
      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
      }
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.clearRect(0, 0, canvas.width, canvas.height);

      const lineYRatio = liveConfigRef.current.entryLineY;
      const exitYRatio = liveConfigRef.current.exitLineY;
      const isDual = liveConfigRef.current.dualLineEnabled;
      const dirMode = liveConfigRef.current.directionMode;
      const poly = liveConfigRef.current.roiPolygon;
      const showRoi = (liveConfigRef.current.roiEnabled || liveConfigRef.current.zoneEditMode === 'roi') && poly.length >= 1;
      const isEditingRoi = liveConfigRef.current.zoneEditMode === 'roi';
      const showZoneBand = liveConfigRef.current.zoneOnlyOcr && liveTracking && inputMode !== 'image';
      const wMap = liveConfigRef.current.watchlistMap;

      // Draw Polygon ROI mask (dim exterior so monitored lanes pop out cleanly)
      if (showRoi && poly.length >= 3) {
        ctx.save();
        ctx.fillStyle = 'rgba(7, 10, 14, 0.45)';
        ctx.beginPath();
        ctx.rect(0, 0, canvas.width, canvas.height);
        ctx.moveTo(poly[0].x * canvas.width, poly[0].y * canvas.height);
        for (let i = 1; i < poly.length; i++) {
          ctx.lineTo(poly[i].x * canvas.width, poly[i].y * canvas.height);
        }
        ctx.closePath();
        ctx.fill('evenodd');

        ctx.strokeStyle = isEditingRoi ? '#F59E0B' : 'rgba(245, 158, 11, 0.72)';
        ctx.lineWidth = Math.max(2, canvas.width / 460);
        ctx.setLineDash(isEditingRoi ? [] : [8, 6]);
        ctx.beginPath();
        ctx.moveTo(poly[0].x * canvas.width, poly[0].y * canvas.height);
        for (let i = 1; i < poly.length; i++) {
          ctx.lineTo(poly[i].x * canvas.width, poly[i].y * canvas.height);
        }
        ctx.closePath();
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.restore();
      }

      if (showRoi && isEditingRoi) {
        const radius = Math.max(6, canvas.width / 110);
        ctx.save();
        for (let i = 0; i < poly.length; i++) {
          const px = poly[i].x * canvas.width;
          const py = poly[i].y * canvas.height;
          ctx.fillStyle = '#F59E0B';
          ctx.strokeStyle = '#0B0F14';
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.arc(px, py, radius, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
        }
        ctx.restore();
      }

      // Subtle shaded OCR capture band when Zone OCR is active
      if (showZoneBand) {
        const bandTop = (Math.max(120, lineYRatio * 1000 - 360) / 1000) * canvas.height;
        const bandBot = (Math.min(960, lineYRatio * 1000 + 320) / 1000) * canvas.height;
        ctx.save();
        ctx.fillStyle = 'rgba(56, 189, 248, 0.055)';
        ctx.fillRect(0, bandTop, canvas.width, Math.max(0, bandBot - bandTop));
        ctx.strokeStyle = 'rgba(56, 189, 248, 0.22)';
        ctx.lineWidth = 1;
        ctx.setLineDash([4, 6]);
        ctx.beginPath();
        ctx.moveTo(0, bandTop);
        ctx.lineTo(canvas.width, bandTop);
        ctx.moveTo(0, bandBot);
        ctx.lineTo(canvas.width, bandBot);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.restore();
      }

      // Draw Entry Line
      const lineYpx = lineYRatio * canvas.height;
      const entryStroke = isDual ? '#22C55E' : '#38BDF8';
      ctx.save();
      ctx.strokeStyle = entryStroke;
      ctx.lineWidth = Math.max(2, canvas.width / 420);
      ctx.setLineDash([10, 8]);
      ctx.beginPath();
      ctx.moveTo(0, lineYpx);
      ctx.lineTo(canvas.width, lineYpx);
      ctx.stroke();
      ctx.setLineDash([]);
      const zoneLabel = isDual
        ? `Entry Line (${Math.round(lineYRatio * 100)}%)`
        : dirMode === 'top-to-bottom-entry'
          ? 'Entry Zone Line (↓ Entry / ↑ Exit)'
          : 'Entry Zone Line (↑ Entry / ↓ Exit)';
      ctx.font = `600 ${Math.max(12, Math.round(canvas.width / 72))}px "Public Sans", sans-serif`;
      const zw = ctx.measureText(zoneLabel).width;
      ctx.fillStyle = 'rgba(11, 15, 20, 0.85)';
      ctx.fillRect(10, Math.max(4, lineYpx - 26), zw + 14, 22);
      ctx.fillStyle = entryStroke;
      ctx.fillText(zoneLabel, 17, Math.max(19, lineYpx - 10));
      ctx.restore();

      // Draw Exit Line when Dual Counting Line mode is enabled
      if (isDual) {
        const exitPx = exitYRatio * canvas.height;
        ctx.save();
        ctx.strokeStyle = '#38BDF8';
        ctx.lineWidth = Math.max(2, canvas.width / 420);
        ctx.setLineDash([10, 8]);
        ctx.beginPath();
        ctx.moveTo(0, exitPx);
        ctx.lineTo(canvas.width, exitPx);
        ctx.stroke();
        ctx.setLineDash([]);
        const exitLabel = `Exit Line (${Math.round(exitYRatio * 100)}%)`;
        ctx.font = `600 ${Math.max(12, Math.round(canvas.width / 72))}px "Public Sans", sans-serif`;
        const ew = ctx.measureText(exitLabel).width;
        ctx.fillStyle = 'rgba(11, 15, 20, 0.85)';
        ctx.fillRect(10, Math.max(4, exitPx - 26), ew + 14, 22);
        ctx.fillStyle = '#38BDF8';
        ctx.fillText(exitLabel, 17, Math.max(19, exitPx - 10));
        ctx.restore();
      }

      // Draw vehicle and plate boxes
      for (const item of items) {
        const [y1n, x1n, y2n, x2n] = item.box;
        const x = (x1n / 1000) * canvas.width;
        const y = (y1n / 1000) * canvas.height;
        const w = ((x2n - x1n) / 1000) * canvas.width;
        const h = ((y2n - y1n) / 1000) * canvas.height;

        const match =
          item.watchlistMatch ||
          (item.plateNormalized
            ? wMap.get(item.plateNormalized.toUpperCase().replace(/[^A-Z0-9]/g, ''))
            : undefined);

        const color = match
          ? match.listType === 'blacklist'
            ? '#EF4444'
            : match.listType === 'watch'
              ? '#F59E0B'
              : '#22C55E'
          : item.validationStatus === 'verified'
            ? '#22C55E'
            : item.validationStatus === 'review'
              ? '#F59E0B'
              : '#38BDF8';

        ctx.strokeStyle = color;
        ctx.lineWidth = match ? Math.max(3, canvas.width / 280) : Math.max(2, canvas.width / 420);
        ctx.strokeRect(x, y, w, h);

        const prefix = match ? `[${match.listType.toUpperCase()}] ` : '';
        const labelText = `${prefix}ID ${item.trackId} · ${item.category} ${Math.round(item.vehicleConfidence * 100)}%${
          item.plateNormalized ? ` · ${item.plateNormalized}` : ''
        }`;
        const fontSize = Math.max(12, Math.round(canvas.width / 70));
        ctx.font = `600 ${fontSize}px "JetBrains Mono", monospace`;
        const tw = ctx.measureText(labelText).width;
        const labelH = fontSize + 10;
        const ly = Math.max(0, y - labelH);
        ctx.fillStyle = match?.listType === 'blacklist' ? 'rgba(127, 29, 29, 0.94)' : 'rgba(11, 15, 20, 0.88)';
        ctx.fillRect(x, ly, tw + 12, labelH);
        ctx.fillStyle = match?.listType === 'blacklist' ? '#FEE2E2' : color;
        ctx.fillText(labelText, x + 6, ly + fontSize + 2);

        // Draw plate sub-box if localized
        const [py1, px1, py2, px2] = item.plateBox;
        if (py2 > py1 && px2 > px1) {
          ctx.strokeStyle = '#F59E0B';
          ctx.lineWidth = 2;
          ctx.strokeRect(
            (px1 / 1000) * canvas.width,
            (py1 / 1000) * canvas.height,
            ((px2 - px1) / 1000) * canvas.width,
            ((py2 - py1) / 1000) * canvas.height,
          );
        }
      }
    },
    [inputMode, liveTracking],
  );

  // Redraw overlay whenever line position, zone toggle, watchlist, or overlays change
  useEffect(() => {
    const vid = videoRef.current;
    const img = imageRef.current;
    if (inputMode === 'image' && img && img.naturalWidth > 0) {
      drawOverlay(overlays, img.naturalWidth, img.naturalHeight);
    } else if (vid && vid.videoWidth > 0) {
      drawOverlay(overlays, vid.videoWidth, vid.videoHeight);
    } else {
      drawOverlay(overlays, 960, 540);
    }
  }, [
    drawOverlay,
    overlays,
    inputMode,
    entryLineY,
    exitLineY,
    dualLineEnabled,
    roiEnabled,
    roiPolygon,
    zoneEditMode,
    directionMode,
    zoneOnlyOcr,
    watchlistMap,
  ]);

  const startWebcam = async () => {
    setErrorMsg(null);
    setStatusNote(null);
    setInputMode('webcam');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'environment', width: { ideal: 1280 }, height: { ideal: 720 } },
        audio: false,
      });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
      }
      trackerRef.current.reset();
      cooldownMapRef.current.clear();
      alertedKeysRef.current.clear();
      setActiveAlert(null);
      setTimelineMarkers([]);
      setZoneCounts({ entry: 0, exit: 0 });
      setOverlays([]);
      setCameraActive(true);
      ocrErrorShownRef.current = false;
      if (liveTracking) {
        void ensureLocalDetector();
        setStatusNote('Webcam live · Real-time vehicle tracking active.');
      } else {
        setStatusNote('Webcam live. Click "Scan Frame" or enable Live Tracking.');
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to access webcam.';
      setErrorMsg(`Camera permission or device error: ${msg}`);
    }
  };

  const loadUploadedFile = useCallback(
    (file: File) => {
      setErrorMsg(null);
      setStatusNote(null);
      setOverlays([]);
      trackerRef.current.reset();
      stopWebcam();

      const lowerName = file.name.toLowerCase();
      const isVideo =
        file.type.startsWith('video/') ||
        /\.(mp4|webm|mov|m4v|ogv|ogg)$/.test(lowerName);
      const isImage =
        file.type.startsWith('image/') ||
        /\.(jpe?g|png|webp|bmp)$/.test(lowerName);

      if (isVideo) {
        if (file.size > MAX_VIDEO_BYTES) {
          setErrorMsg('Video file exceeds 500 MB limit. Please upload a shorter clip.');
          return;
        }
        if (videoUrl) URL.revokeObjectURL(videoUrl);
        if (imageUrl) {
          URL.revokeObjectURL(imageUrl);
          setImageUrl(null);
        }
        const url = URL.createObjectURL(file);
        setVideoUrl(url);
        setMediaFileName(file.name);
        setInputMode('video');
        setIsPlaying(false);
        setVideoTime(0);
        setVideoDuration(0);
        setAdjustingZone(false);
        setZoneCounts({ entry: 0, exit: 0 });
        setActiveAlert(null);
        setTimelineMarkers([]);
        cooldownMapRef.current.clear();
        alertedKeysRef.current.clear();
        ocrErrorShownRef.current = false;
        setStatusNote(`Loaded "${file.name}". Press Play for instant real-time vehicle tracking.`);
        if (liveTracking) {
          void ensureLocalDetector();
        }
        window.setTimeout(() => {
          videoRef.current?.load();
        }, 0);
      } else if (isImage) {
        if (file.size > MAX_IMAGE_BYTES) {
          setErrorMsg('Image file exceeds 12 MB limit.');
          return;
        }
        if (imageUrl) URL.revokeObjectURL(imageUrl);
        if (videoUrl) {
          URL.revokeObjectURL(videoUrl);
          setVideoUrl(null);
        }
        const url = URL.createObjectURL(file);
        setImageUrl(url);
        setMediaFileName(file.name);
        setInputMode('image');
        setIsPlaying(false);
        setStatusNote(`Loaded image "${file.name}". Click "Scan Frame" to run vehicle & Indian plate recognition.`);
      } else {
        setErrorMsg('Unsupported file format. Please select an MP4/WebM/MOV video or JPG/PNG/WebP image.');
      }
    },
    [imageUrl, stopWebcam, videoUrl, liveTracking, ensureLocalDetector],
  );

  useEffect(() => {
    if (uploadTrigger > 0 && uploadTrigger !== lastUploadTriggerRef.current) {
      lastUploadTriggerRef.current = uploadTrigger;
      fileInputRef.current?.click();
    }
  }, [uploadTrigger]);

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    loadUploadedFile(file);
    e.target.value = '';
  };



  const togglePlayPause = async () => {
    const vid = videoRef.current;
    if (!vid || !videoUrl) return;
    setErrorMsg(null);
    if (vid.paused || vid.ended) {
      try {
        if (vid.ended) vid.currentTime = 0;
        vid.playbackRate = playbackRate;
        await vid.play();
        setIsPlaying(true);
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Unable to start video playback.';
        setErrorMsg(`Playback failed: ${msg}`);
      }
    } else {
      vid.pause();
      setIsPlaying(false);
    }
  };

  const handleSeek = (nextTime: number) => {
    const vid = videoRef.current;
    if (!vid) return;
    vid.currentTime = nextTime;
    setVideoTime(nextTime);
  };

  const handleRestartVideo = () => {
    const vid = videoRef.current;
    if (!vid) return;
    vid.currentTime = 0;
    setVideoTime(0);
    trackerRef.current.reset();
    cooldownMapRef.current.clear();
    alertedKeysRef.current.clear();
    setActiveAlert(null);
    setTimelineMarkers([]);
    setZoneCounts({ entry: 0, exit: 0 });
    setOverlays([]);
    if (vid.paused) {
      void vid.play().then(() => setIsPlaying(true)).catch(() => {});
    }
  };

  const handleStepFrame = (deltaFrames: number) => {
    const vid = videoRef.current;
    if (!vid || !videoUrl) return;
    if (!vid.paused) {
      vid.pause();
      setIsPlaying(false);
    }
    const maxDur = Number.isFinite(vid.duration) && vid.duration > 0 ? vid.duration : 99999;
    const nextTime = Math.max(0, Math.min(maxDur, vid.currentTime + deltaFrames / 30));
    vid.currentTime = nextTime;
    setVideoTime(nextTime);
  };

  const handleExportSnapshot = () => {
    const sourceEl =
      inputMode === 'image' ? imageRef.current : videoRef.current;
    const overlay = overlayCanvasRef.current;
    if (!sourceEl || !overlay) return;

    const w = inputMode === 'image' ? (sourceEl as HTMLImageElement).naturalWidth : (sourceEl as HTMLVideoElement).videoWidth;
    const h = inputMode === 'image' ? (sourceEl as HTMLImageElement).naturalHeight : (sourceEl as HTMLVideoElement).videoHeight;
    if (!w || !h) {
      setErrorMsg('Load a video frame or image before exporting a snapshot.');
      return;
    }

    const out = document.createElement('canvas');
    out.width = w;
    out.height = h;
    const ctx = out.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(sourceEl, 0, 0, w, h);
    ctx.drawImage(overlay, 0, 0, w, h);

    const ts = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
    const link = document.createElement('a');
    link.download = `vahansight_snapshot_${ts}.png`;
    link.href = out.toDataURL('image/png');
    link.click();
    setStatusNote(`Exported annotated snapshot (${w}×${h} PNG).`);
  };

  const handleToggleMute = () => {
    const vid = videoRef.current;
    const next = !isMuted;
    setIsMuted(next);
    if (vid) vid.muted = next;
  };

  const handleCycleSpeed = () => {
    const speeds = [0.5, 1, 1.5, 2];
    const nextIdx = (speeds.indexOf(playbackRate) + 1) % speeds.length;
    const nextRate = speeds[nextIdx];
    setPlaybackRate(nextRate);
    if (videoRef.current) videoRef.current.playbackRate = nextRate;
  };

  const formatSeconds = (sec: number) => {
    if (!Number.isFinite(sec) || sec < 0) return '00:00';
    const m = Math.floor(sec / 60);
    const s = Math.floor(sec % 60);
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  };

  const analyzeCurrentFrame = useCallback(async () => {
    if (inFlightRef.current) return;

    let sourceEl: HTMLVideoElement | HTMLImageElement | null = null;
    let srcW = 0;
    let srcH = 0;

    if (inputMode === 'image') {
      const img = imageRef.current;
      if (!img || !img.complete || img.naturalWidth === 0) {
        setErrorMsg('Upload a traffic image first.');
        return;
      }
      sourceEl = img;
      srcW = img.naturalWidth;
      srcH = img.naturalHeight;
    } else {
      const vid = videoRef.current;
      if (!vid || vid.readyState < 2 || vid.videoWidth === 0) {
        setErrorMsg(inputMode === 'webcam' ? 'Start the webcam before scanning.' : 'Upload and load a video before scanning.');
        return;
      }
      sourceEl = vid;
      srcW = vid.videoWidth;
      srcH = vid.videoHeight;
    }

    inFlightRef.current = true;
    setAnalyzing(true);
    setErrorMsg(null);
    setEvalSavedMsg(null);

    try {
      const maxWidth = fastMode ? Math.min(640, settings.processingWidth || 640) : settings.processingWidth || 960;
      const jpegQuality = fastMode ? 0.68 : 0.82;
      const targetW = Math.min(srcW, maxWidth);
      const targetH = Math.max(1, Math.round(srcH * (targetW / srcW)));

      if (!captureCanvasRef.current) {
        captureCanvasRef.current = document.createElement('canvas');
      }
      const captureCanvas = captureCanvasRef.current;
      if (captureCanvas.width !== targetW || captureCanvas.height !== targetH) {
        captureCanvas.width = targetW;
        captureCanvas.height = targetH;
      }
      const capCtx = captureCanvas.getContext('2d');
      if (!capCtx) throw new Error('Unable to initialize frame capture canvas.');
      capCtx.drawImage(sourceEl, 0, 0, targetW, targetH);

      const jpegDataUrl = captureCanvas.toDataURL('image/jpeg', jpegQuality);

      const resp = await fetch('/api/anpr/analyze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          imageBase64: jpegDataUrl,
          mimeType: 'image/jpeg',
          detectionThreshold: settings.detectionThreshold,
          ocrThreshold: settings.ocrThreshold,
          fastMode,
        }),
      });

      const body = (await resp.json()) as AnalyzeApiResponse & { error?: string; retryAfterSec?: number };
      if (resp.status === 429) {
        const waitSec = Math.max(5, Math.min(90, Math.ceil(body.retryAfterSec || 12)));
        ocrCooldownUntilRef.current = Date.now() + waitSec * 1000;
        setOcrCooldownSec(waitSec);
        setAutoDetect(false);
        return;
      }
      if (!resp.ok) {
        throw new Error(body.error || `Analysis request failed (HTTP ${resp.status}).`);
      }

      const nowMs = Date.now();
      const tracked = trackerRef.current.update(
        body.vehicles || [],
        entryLineY,
        directionMode,
        settings.ocrThreshold,
        nowMs,
        { enabled: dualLineEnabled, exitLineRatio: exitLineY },
        roiEnabled ? roiPolygon : undefined,
      );

      // Check watchlist matches & record video timeline markers
      const frameTime = inputMode === 'video' ? videoRef.current?.currentTime : undefined;
      for (const item of tracked) {
        const hit = handleWatchlistHit(item, frameTime);
        if (!hit && typeof frameTime === 'number' && (item.plateNormalized || tracked.length <= 4)) {
          recordTimelineMarker(frameTime, item.plateNormalized || item.category, item.category, false);
        }
      }

      // Render overlay and release scan lock immediately before background persistence
      setOverlays(tracked);
      setLastLatencyMs(body.processingMs);
      setLighting(body.lightingCondition || 'daylight');
      setFramesAnalyzed((c) => c + 1);
      drawOverlay(tracked, srcW, srcH);

      // Synchronously slice crops for qualifying detections so canvas can be reused safely
      const cooldownMs = settings.duplicateCooldownSec * 1000;
      const pendingWrites: Array<{
        item: ActiveTrackOverlay;
        dedupeKey: string;
        vehicleCrop: string;
        plateCrop: string;
      }> = [];

      for (const item of tracked) {
        if (!settings.saveUnverifiedPlates && item.validationStatus === 'rejected') {
          continue;
        }
        const dedupeKey = item.plateNormalized
          ? `${activeCameraId}::${item.plateNormalized}`
          : `${activeCameraId}::TRK_${item.trackId}`;
        const lastSaved = cooldownMapRef.current.get(dedupeKey) || 0;
        if (nowMs - lastSaved < cooldownMs) {
          continue;
        }
        // Optimistically reserve cooldown key to prevent duplicate writes during overlapping fast scans
        cooldownMapRef.current.set(dedupeKey, nowMs);

        const vehicleCrop = cropNormalizedRegion(
          captureCanvas,
          { ymin: item.box[0], xmin: item.box[1], ymax: item.box[2], xmax: item.box[3] },
          0.05,
          440,
        );
        const plateRegion =
          item.plateBox[2] > item.plateBox[0] && item.plateBox[3] > item.plateBox[1]
            ? { ymin: item.plateBox[0], xmin: item.plateBox[1], ymax: item.plateBox[2], xmax: item.plateBox[3] }
            : null;
        const plateCrop = plateRegion ? cropNormalizedRegion(captureCanvas, plateRegion, 0.14, 340) : '';
        pendingWrites.push({ item, dedupeKey, vehicleCrop, plateCrop });
      }

      setStatusNote(
        `Detected ${tracked.length} vehicle${tracked.length === 1 ? '' : 's'} in ${body.processingMs} ms${
          pendingWrites.length > 0
            ? ` · Saving ${pendingWrites.length} record${pendingWrites.length === 1 ? '' : 's'}...`
            : ' · Deduplicated or awaiting plates'
        }`,
      );

      // Persist Firestore + IndexedDB writes in parallel without blocking the next frame scan
      if (pendingWrites.length > 0) {
        void Promise.allSettled(
          pendingWrites.map(async ({ item, dedupeKey, vehicleCrop, plateCrop }) => {
            const hasLocalCrop = Boolean(vehicleCrop || plateCrop);
            try {
              const detectionId = await saveDetectionAtomic(uid, item, activeCameraId, activeCameraName, hasLocalCrop);
              item.savedDetectionId = detectionId;
              if (hasLocalCrop) {
                await saveLocalCrop({
                  detectionId,
                  vehicleDataUrl: vehicleCrop,
                  plateDataUrl: plateCrop,
                  savedAtMs: nowMs,
                });
              }
              return true;
            } catch (writeErr) {
              // Release cooldown on failed write so it can retry cleanly
              cooldownMapRef.current.delete(dedupeKey);
              throw writeErr;
            }
          }),
        ).then((results) => {
          const okCount = results.filter((r) => r.status === 'fulfilled').length;
          const failCount = results.length - okCount;
          if (okCount > 0) {
            setSavedCount((c) => c + okCount);
            onDetectionSaved();
          }
          if (failCount > 0) {
            setErrorMsg(`Failed to save ${failCount} detection record${failCount === 1 ? '' : 's'}. Check connection or permissions.`);
          } else {
            setStatusNote(
              `Detected ${tracked.length} vehicle${tracked.length === 1 ? '' : 's'} in ${body.processingMs} ms · Saved ${okCount} new record${okCount === 1 ? '' : 's'}.`,
            );
          }
        });
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Frame analysis failed.';
      setErrorMsg(msg);
      setAutoDetect(false);
    } finally {
      inFlightRef.current = false;
      setAnalyzing(false);
    }
  }, [
    inputMode,
    fastMode,
    settings,
    entryLineY,
    directionMode,
    activeCameraId,
    activeCameraName,
    uid,
    drawOverlay,
    onDetectionSaved,
    handleWatchlistHit,
    recordTimelineMarker,
  ]);

  // Countdown timer for automatic OCR cooldown recovery after a 429 rate-limit response
  useEffect(() => {
    if (ocrCooldownSec <= 0) return;
    const timer = window.setInterval(() => {
      const remaining = Math.max(0, Math.ceil((ocrCooldownUntilRef.current - Date.now()) / 1000));
      setOcrCooldownSec(remaining);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [ocrCooldownSec]);

  // Captures up to 4 tracked vehicle crops and reads them together in ONE API call to respect Free Tier RPM limits
  const runBatchedPlateOcr = useCallback(
    async (candidates: ActiveTrackOverlay[], vid: HTMLVideoElement) => {
      if (candidates.length === 0 || ocrInFlightRef.current) return;
      if (vid.readyState < 2 || !vid.videoWidth || !vid.videoHeight) return;

      const vw = vid.videoWidth;
      const vh = vid.videoHeight;
      const batch: Array<{
        trackId: number;
        cropCanvas: HTMLCanvasElement;
        vehicleCropUrl: string;
      }> = [];

      for (const candidate of candidates) {
        const [y1n, x1n, y2n, x2n] = candidate.box;
        const sx = Math.max(0, Math.floor((x1n / 1000) * vw));
        const sy = Math.max(0, Math.floor((y1n / 1000) * vh));
        const sw = Math.min(vw - sx, Math.max(24, Math.ceil(((x2n - x1n) / 1000) * vw)));
        const sh = Math.min(vh - sy, Math.max(24, Math.ceil(((y2n - y1n) / 1000) * vh)));
        const outW = Math.min(400, Math.max(120, sw));
        const outH = Math.max(60, Math.round(sh * (outW / sw)));

        const cropCanvas = document.createElement('canvas');
        cropCanvas.width = outW;
        cropCanvas.height = outH;
        const ctx = cropCanvas.getContext('2d');
        if (!ctx) continue;
        ctx.drawImage(vid, sx, sy, sw, sh, 0, 0, outW, outH);
        if (liveConfigRef.current.enhanceDarkCrops) {
          enhanceCropForOcr(cropCanvas);
        }
        batch.push({
          trackId: candidate.trackId,
          cropCanvas,
          vehicleCropUrl: cropCanvas.toDataURL('image/jpeg', 0.78),
        });
      }

      if (batch.length === 0) return;

      const startedMs = Date.now();
      ocrInFlightRef.current = true;
      // Space live OCR calls at >= 4.5s (~13 RPM max) to stay safely within Free Tier 15 RPM
      nextOcrAllowedAtRef.current = startedMs + 4500;
      setOcrActiveCount(batch.length);
      for (const item of batch) {
        trackerRef.current.markOcrInFlight(item.trackId, true, startedMs);
      }

      try {
        const resp = await fetch('/api/anpr/read-plates', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            crops: batch.map((b) => ({
              trackId: b.trackId,
              imageBase64: b.vehicleCropUrl,
              mimeType: 'image/jpeg',
            })),
          }),
        });

        const body = (await resp.json()) as ReadPlatesBatchApiResponse & { error?: string; retryAfterSec?: number };
        if (resp.status === 429) {
          const waitSec = Math.max(5, Math.min(90, Math.ceil(body.retryAfterSec || 12)));
          ocrCooldownUntilRef.current = Date.now() + waitSec * 1000;
          setOcrCooldownSec(waitSec);
          return;
        }
        if (!resp.ok) {
          throw new Error(body.error || `Plate read failed (${resp.status}).`);
        }

        ocrErrorShownRef.current = false;
        setOcrCooldownSec(0);
        setLastLatencyMs(body.processingMs);

        const cfg = liveConfigRef.current;
        const batchById = new Map(batch.map((b) => [b.trackId, b]));
        const nowMs = Date.now();

        for (const result of body.results || []) {
          const source = batchById.get(result.trackId);
          if (!source) continue;
          const updated = trackerRef.current.attachPlateResult(result.trackId, result.plate, cfg.ocrThreshold);
          if (!updated) continue;

          if (updated.plateNormalized) {
            const hit = handleWatchlistHit(updated, inputMode === 'video' ? vid.currentTime : undefined);
            if (!hit && inputMode === 'video') {
              recordTimelineMarker(vid.currentTime, updated.plateNormalized, updated.category, false);
            }
          }

          if (updated.plateNormalized || (cfg.saveUnverifiedPlates && updated.validationStatus !== 'rejected')) {
            const dedupeKey = updated.plateNormalized
              ? `${cfg.activeCameraId}::${updated.plateNormalized}`
              : `${cfg.activeCameraId}::TRK_${updated.trackId}`;
            const lastSaved = cooldownMapRef.current.get(dedupeKey) || 0;
            if (nowMs - lastSaved >= cfg.duplicateCooldownSec * 1000) {
              cooldownMapRef.current.set(dedupeKey, nowMs);
              const hasPlateBox = result.plate.box[2] > result.plate.box[0] && result.plate.box[3] > result.plate.box[1];
              const plateCropUrl = hasPlateBox
                ? cropNormalizedRegion(
                    source.cropCanvas,
                    {
                      ymin: result.plate.box[0],
                      xmin: result.plate.box[1],
                      ymax: result.plate.box[2],
                      xmax: result.plate.box[3],
                    },
                    0.14,
                    320,
                  )
                : '';
              const hasLocalCrop = Boolean(source.vehicleCropUrl || plateCropUrl);
              saveDetectionAtomic(cfg.uid, updated, cfg.activeCameraId, cfg.activeCameraName, hasLocalCrop)
                .then(async (detectionId) => {
                  trackerRef.current.setSavedDetectionId(updated.trackId, detectionId);
                  if (hasLocalCrop) {
                    await saveLocalCrop({
                      detectionId,
                      vehicleDataUrl: source.vehicleCropUrl,
                      plateDataUrl: plateCropUrl,
                      savedAtMs: nowMs,
                    });
                  }
                  setSavedCount((c) => c + 1);
                  onDetectionSaved();
                })
                .catch(() => {
                  cooldownMapRef.current.delete(dedupeKey);
                });
            }
          }
        }
      } catch (err) {
        if (!ocrErrorShownRef.current) {
          ocrErrorShownRef.current = true;
          const msg = err instanceof Error ? err.message : 'Plate OCR error.';
          setErrorMsg(msg);
        }
      } finally {
        for (const item of batch) {
          trackerRef.current.markOcrInFlight(item.trackId, false);
        }
        ocrInFlightRef.current = false;
        setOcrActiveCount(0);
      }
    },
    [onDetectionSaved, inputMode, handleWatchlistHit, recordTimelineMarker],
  );

  // Real-time WebGL tracking loop: runs continuously while video plays or webcam streams
  useEffect(() => {
    const shouldRun =
      liveTracking &&
      inputMode !== 'image' &&
      ((inputMode === 'webcam' && cameraActive) || (inputMode === 'video' && isPlaying && Boolean(videoUrl)));

    if (!shouldRun) {
      setLiveFps(0);
      return;
    }

    let cancelled = false;
    let rafId = 0;
    let fpsFrames = 0;
    let fpsWindowStart = performance.now();

    const startLoop = async () => {
      const model = await ensureLocalDetector();
      if (!model || cancelled) return;

      const step = async () => {
        if (cancelled) return;
        const vid = videoRef.current;
        if (!vid || vid.readyState < 2 || vid.videoWidth === 0 || (inputMode === 'video' && vid.paused)) {
          if (!cancelled) rafId = window.requestAnimationFrame(() => void step());
          return;
        }

        const cfg = liveConfigRef.current;
        try {
          const boxes = await detectVehiclesLocal(
            model,
            vid,
            vid.videoWidth,
            vid.videoHeight,
            cfg.detectionThreshold,
          );
          if (cancelled) return;

          const nowMs = Date.now();
          const visible = trackerRef.current.updateLocal(
            boxes,
            cfg.entryLineY,
            cfg.directionMode,
            nowMs,
            { enabled: cfg.dualLineEnabled, exitLineRatio: cfg.exitLineY },
            cfg.roiEnabled ? cfg.roiPolygon : undefined,
          );

          // Draw immediately to canvas without waiting for React state commit
          drawOverlay(visible, vid.videoWidth, vid.videoHeight);

          fpsFrames += 1;
          const perfNow = performance.now();
          if (perfNow - fpsWindowStart >= 500) {
            setLiveFps(Math.round((fpsFrames * 1000) / (perfNow - fpsWindowStart)));
            fpsFrames = 0;
            fpsWindowStart = perfNow;
          }

          // Throttle React sidebar / counters to ~6 fps to avoid UI jank
          if (perfNow - lastHudSyncRef.current >= 160) {
            lastHudSyncRef.current = perfNow;
            setOverlays(visible);
            setZoneCounts({
              entry: trackerRef.current.entryCount,
              exit: trackerRef.current.exitCount,
            });
          }

          // Dispatch rate-paced batched OCR (skipped while scrubbing or fast-forwarding at >1.5x)
          if (
            cfg.liveOcrEnabled &&
            !isScrubbingRef.current &&
            (inputMode !== 'video' || cfg.playbackRate <= 1.5) &&
            !ocrInFlightRef.current &&
            nowMs >= ocrCooldownUntilRef.current &&
            nowMs >= nextOcrAllowedAtRef.current
          ) {
            const candidates = trackerRef.current.getOcrCandidates(nowMs, 4, 6500, {
              zoneOnly: cfg.zoneOnlyOcr,
              entryLineRatio: cfg.entryLineY,
            });
            if (candidates.length > 0) {
              void runBatchedPlateOcr(candidates, vid);
            }
          }
        } catch {
          // Skip transient frame-decode errors without breaking the rAF loop
        }

        if (!cancelled) {
          rafId = window.requestAnimationFrame(() => void step());
        }
      };

      rafId = window.requestAnimationFrame(() => void step());
    };

    void startLoop();
    return () => {
      cancelled = true;
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, [liveTracking, inputMode, cameraActive, isPlaying, videoUrl, ensureLocalDetector, drawOverlay, runBatchedPlateOcr]);

  // Chained loop for full-frame server Auto-Scan (only used when Live Tracking is turned off)
  useEffect(() => {
    if (!autoDetect || liveTracking || inputMode === 'image') return;
    let cancelled = false;
    let timerId: number | undefined;
    const minDelay = fastMode
      ? Math.max(350, Math.round(settings.frameSkipIntervalSec * 1000))
      : Math.max(1000, Math.round(settings.frameSkipIntervalSec * 1000));

    const tick = async () => {
      if (cancelled) return;
      if (!(inputMode === 'video' && videoRef.current?.paused)) {
        await analyzeCurrentFrame();
      }
      if (!cancelled) {
        timerId = window.setTimeout(() => void tick(), minDelay);
      }
    };

    timerId = window.setTimeout(() => void tick(), 200);
    return () => {
      cancelled = true;
      if (timerId !== undefined) window.clearTimeout(timerId);
    };
  }, [autoDetect, liveTracking, inputMode, fastMode, settings.frameSkipIntervalSec, analyzeCurrentFrame]);

  // Interactive pointer handler for Entry Line, Exit Line, and Polygon ROI vertices
  const handleCanvasPointer = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (zoneEditMode === 'none') return;
    const rect = e.currentTarget.getBoundingClientRect();
    const nx = Math.max(0.01, Math.min(0.99, (e.clientX - rect.left) / Math.max(1, rect.width)));
    const ny = Math.max(0.04, Math.min(0.96, (e.clientY - rect.top) / Math.max(1, rect.height)));

    if (zoneEditMode === 'roi') {
      if (e.type === 'pointerdown') {
        // Grab nearest existing vertex if close, otherwise append a new polygon vertex
        let foundIdx: number | null = null;
        let bestDist = 0.055;
        roiPolygon.forEach((p, idx) => {
          const d = Math.hypot(p.x - nx, p.y - ny);
          if (d < bestDist) {
            bestDist = d;
            foundIdx = idx;
          }
        });
        if (foundIdx !== null) {
          draggingVertexIdxRef.current = foundIdx;
        } else if (roiPolygon.length < 10) {
          setRoiPolygon((prev) => [...prev, { x: Number(nx.toFixed(3)), y: Number(ny.toFixed(3)) }]);
          setRoiEnabled(true);
        }
      } else if (e.type === 'pointermove' && draggingVertexIdxRef.current !== null) {
        const idx = draggingVertexIdxRef.current;
        setRoiPolygon((prev) =>
          prev.map((p, i) => (i === idx ? { x: Number(nx.toFixed(3)), y: Number(ny.toFixed(3)) } : p)),
        );
      } else if (e.type === 'pointerup' || e.type === 'pointerleave') {
        draggingVertexIdxRef.current = null;
      }
      return;
    }

    if (e.type === 'pointerdown') draggingLineRef.current = true;
    if (e.type === 'pointerup' || e.type === 'pointerleave') draggingLineRef.current = false;
    if (!draggingLineRef.current) return;
    const clamped = Math.max(0.12, Math.min(0.88, Number(ny.toFixed(3))));
    if (zoneEditMode === 'entry') setEntryLineY(clamped);
    else if (zoneEditMode === 'exit') setExitLineY(clamped);
  };

  const handleLogGroundTruth = async () => {
    if (!gtPlate.trim() || overlays.length === 0) return;
    const target = overlays[0];
    try {
      await logEvaluationCase(uid, {
        cameraId: activeCameraId,
        groundTruthPlate: gtPlate,
        predictedPlate: target.plateNormalized,
        groundTruthCategory: gtCategory,
        predictedCategory: target.category,
        ocrConfidence: target.ocrConfidence,
        latencyMs: lastLatencyMs || 0,
      });
      setEvalSavedMsg(
        target.plateNormalized === gtPlate.toUpperCase().replace(/[^A-Z0-9]/g, '')
          ? 'Logged exact OCR match to Evaluation metrics.'
          : 'Logged OCR comparison mismatch to Evaluation metrics.',
      );
      setGtPlate('');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to log evaluation case.');
    }
  };

  return (
    <div className="space-y-5">
      {/* Control toolbar */}
      <div className="bg-[#11161D] border border-[#242E3A] rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold bg-[#1C2430] border border-[#324052] text-[#E6EDF3] rounded-lg hover:bg-[#242E3A] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Upload className="w-3.5 h-3.5 text-[#F59E0B]" />
            Upload Video / Image
          </button>

          <button
            onClick={() => {
              setAutoDetect(false);
              void startWebcam();
            }}
            className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium border rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              inputMode === 'webcam' && cameraActive
                ? 'bg-[#22C55E]/15 border-[#22C55E] text-[#22C55E]'
                : 'bg-[#0B0F14] border-[#242E3A] text-[#8B98A8] hover:text-[#E6EDF3]'
            }`}
          >
            <Camera className="w-3.5 h-3.5" />
            Start Webcam
          </button>

          <input
            ref={fileInputRef}
            type="file"
            accept="video/*,.mp4,.webm,.mov,.m4v,image/*"
            onChange={handleFileUpload}
            className="hidden"
          />

          {cameraActive && (
            <button
              onClick={stopWebcam}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium border border-[#242E3A] text-[#FCA5A5] rounded-lg hover:bg-[#161C24] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <CameraOff className="w-3.5 h-3.5" />
              Stop Camera
            </button>
          )}

          <select
            value={selectedCameraId}
            onChange={(e) => {
              const id = e.target.value;
              setSelectedCameraId(id);
              const found = browserCameras.find((c) => c.id === id);
              if (found) {
                setEntryLineY(found.entryLineY);
                setDirectionMode(found.directionMode);
              }
            }}
            aria-label="Camera profile"
            className="bg-[#0B0F14] border border-[#242E3A] rounded-lg px-3 py-2 text-xs text-[#E6EDF3] focus:outline-none focus:border-[#38BDF8]"
          >
            <option value="default-browser">Default Browser Source</option>
            {browserCameras.map((c) => (
              <option key={c.id} value={c.id}>
                {c.cameraCode} · {c.name}
              </option>
            ))}
          </select>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {inputMode !== 'image' && (
            <>
              <button
                type="button"
                onClick={() => {
                  const next = !liveTracking;
                  setLiveTracking(next);
                  if (next) {
                    setAutoDetect(false);
                    void ensureLocalDetector();
                  }
                }}
                className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold border rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  liveTracking
                    ? 'bg-[#22C55E]/15 border-[#22C55E] text-[#22C55E]'
                    : 'bg-[#0B0F14] border-[#242E3A] text-[#8B98A8] hover:text-[#E6EDF3]'
                }`}
                title="Real-time in-browser vehicle tracking at smooth video FPS"
              >
                <Activity className="w-3.5 h-3.5" />
                {liveTracking
                  ? trackerState === 'loading'
                    ? 'Loading Tracker...'
                    : 'Live Tracking ON'
                  : 'Live Tracking OFF'}
              </button>

              {liveTracking && (
                <>
                  <button
                    type="button"
                    onClick={() => setLiveOcrEnabled((v) => !v)}
                    className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium border rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      !liveOcrEnabled
                        ? 'bg-[#0B0F14] border-[#242E3A] text-[#8B98A8] hover:text-[#E6EDF3]'
                        : ocrCooldownSec > 0
                          ? 'bg-[#F59E0B]/10 border-[#F59E0B]/60 text-[#F59E0B]'
                          : playbackRate > 1.5 && inputMode === 'video'
                            ? 'bg-[#0B0F14] border-[#242E3A] text-[#8B98A8]'
                            : 'bg-[#38BDF8]/10 border-[#38BDF8]/60 text-[#38BDF8]'
                    }`}
                    title="Automatically read license plates in rate-paced batches (up to 4 vehicles per API call)"
                  >
                    <Zap className="w-3.5 h-3.5" />
                    {!liveOcrEnabled
                      ? 'OCR Paused'
                      : ocrCooldownSec > 0
                        ? `OCR Wait ${ocrCooldownSec}s`
                        : playbackRate > 1.5 && inputMode === 'video'
                          ? `OCR Skipped @${playbackRate}x`
                          : 'Auto Plate OCR'}
                  </button>

                  {liveOcrEnabled && (
                    <>
                      <button
                        type="button"
                        onClick={() => setZoneOnlyOcr((v) => !v)}
                        className={`inline-flex items-center gap-1.5 px-2.5 py-2 text-xs font-medium border rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                          zoneOnlyOcr
                            ? 'bg-[#38BDF8]/10 border-[#38BDF8]/50 text-[#38BDF8]'
                            : 'bg-[#0B0F14] border-[#242E3A] text-[#8B98A8] hover:text-[#E6EDF3]'
                        }`}
                        title="Only OCR vehicles passing inside the highlighted band around the Entry/Exit line"
                      >
                        <Crosshair className="w-3.5 h-3.5" />
                        {zoneOnlyOcr ? 'Zone OCR' : 'Full Frame'}
                      </button>

                      <button
                        type="button"
                        onClick={() => setEnhanceDarkCrops((v) => !v)}
                        className={`inline-flex items-center gap-1.5 px-2.5 py-2 text-xs font-medium border rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                          enhanceDarkCrops
                            ? 'bg-[#F59E0B]/10 border-[#F59E0B]/40 text-[#F59E0B]'
                            : 'bg-[#0B0F14] border-[#242E3A] text-[#8B98A8] hover:text-[#E6EDF3]'
                        }`}
                        title="Auto-lift brightness and contrast on dark/night vehicle crops before OCR"
                      >
                        <Sparkles className="w-3.5 h-3.5" />
                        Low-Light Lift
                      </button>
                    </>
                  )}
                </>
              )}

              <button
                type="button"
                onClick={() => setSoundAlertsEnabled((v) => !v)}
                className={`p-2 border rounded-lg transition-colors shrink-0 cursor-pointer ${
                  soundAlertsEnabled
                    ? 'bg-[#0B0F14] border-[#242E3A] text-[#E6EDF3] hover:bg-[#161C24]'
                    : 'bg-[#0B0F14] border-[#242E3A] text-[#647182] hover:text-[#E6EDF3]'
                }`}
                title={soundAlertsEnabled ? 'Watchlist audio alerts ON' : 'Watchlist audio alerts muted'}
                aria-label="Toggle watchlist alert sound"
              >
                {soundAlertsEnabled ? <Bell className="w-3.5 h-3.5" /> : <BellOff className="w-3.5 h-3.5" />}
              </button>
            </>
          )}

          {(!liveTracking || inputMode === 'image') && (
            <div className="inline-flex items-center rounded-lg border border-[#242E3A] bg-[#0B0F14] p-0.5 text-xs shrink-0">
              <button
                type="button"
                onClick={() => setFastMode(true)}
                className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md font-medium transition-colors whitespace-nowrap cursor-pointer ${
                  fastMode ? 'bg-[#1C2430] text-[#F59E0B]' : 'text-[#8B98A8] hover:text-[#E6EDF3]'
                }`}
              >
                <Zap className="w-3 h-3" />
                Fast
              </button>
              <button
                type="button"
                onClick={() => setFastMode(false)}
                className={`px-2.5 py-1.5 rounded-md font-medium transition-colors whitespace-nowrap cursor-pointer ${
                  !fastMode ? 'bg-[#1C2430] text-[#38BDF8]' : 'text-[#8B98A8] hover:text-[#E6EDF3]'
                }`}
              >
                Detailed
              </button>
            </div>
          )}

          <button
            onClick={() => void analyzeCurrentFrame()}
            disabled={analyzing}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-[#F59E0B] text-[#0B0F14] rounded-lg hover:bg-[#D97706] disabled:opacity-60 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Scan className="w-3.5 h-3.5" />
            {analyzing ? 'Scanning...' : 'Scan Frame'}
          </button>

          {inputMode !== 'image' && !liveTracking && (
            <button
              onClick={() => setAutoDetect((prev) => !prev)}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium border rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                autoDetect
                  ? 'border-[#22C55E] text-[#22C55E] bg-[#22C55E]/10'
                  : 'border-[#242E3A] text-[#E6EDF3] hover:bg-[#161C24]'
              }`}
            >
              {autoDetect ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
              {autoDetect ? `Auto-Scan (${settings.frameSkipIntervalSec}s)` : 'Enable Auto-Scan'}
            </button>
          )}
        </div>
      </div>

      {/* Watchlist alert banner */}
      {activeAlert && (
        <div
          className={`flex items-center justify-between gap-3 rounded-lg px-4 py-3 text-xs border ${
            activeAlert.listType === 'blacklist'
              ? 'bg-[#EF4444]/12 border-[#EF4444]/40 text-[#FECACA]'
              : activeAlert.listType === 'watch'
                ? 'bg-[#F59E0B]/12 border-[#F59E0B]/40 text-[#FDE68A]'
                : 'bg-[#22C55E]/12 border-[#22C55E]/40 text-[#BBF7D0]'
          }`}
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <ShieldAlert className="w-4 h-4 shrink-0" />
            <span className="font-semibold uppercase shrink-0">{activeAlert.listType} Match:</span>
            <span className="plate-mono font-semibold text-[#E6EDF3] shrink-0">{activeAlert.plate}</span>
            <span className="truncate">
              {activeAlert.label}
              {activeAlert.reason ? ` — ${activeAlert.reason}` : ''}
            </span>
          </div>
          <button
            onClick={() => setActiveAlert(null)}
            className="p-1 opacity-75 hover:opacity-100 shrink-0 cursor-pointer"
            aria-label="Dismiss watchlist alert"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Inline errors or feedback */}
      {errorMsg && (
        <div className="flex items-start gap-2.5 bg-[#EF4444]/10 border border-[#EF4444]/30 rounded-lg px-4 py-3 text-sm text-[#FCA5A5]">
          <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}
      {ocrCooldownSec > 0 && !errorMsg && (
        <div className="flex items-center justify-between gap-2.5 bg-[#F59E0B]/10 border border-[#F59E0B]/30 rounded-lg px-4 py-2.5 text-xs text-[#FCD34D]">
          <span className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            Free Tier API rate limit reached — Auto Plate OCR will resume automatically in {ocrCooldownSec}s while live vehicle tracking continues.
          </span>
        </div>
      )}
      {trackerError && !errorMsg && (
        <div className="flex items-start gap-2.5 bg-[#F59E0B]/10 border border-[#F59E0B]/30 rounded-lg px-4 py-2.5 text-xs text-[#FCD34D]">
          <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" />
          <span>Real-time browser tracker unavailable ({trackerError}). Use Scan Frame or turn off Live Tracking to scan via server.</span>
        </div>
      )}
      {statusNote && !errorMsg && !trackerError && (
        <div className="flex items-center justify-between gap-4 bg-[#11161D] border border-[#242E3A] rounded-lg px-4 py-2.5 text-xs text-[#8B98A8]">
          <span className="flex items-center gap-2">
            <CheckCircle2 className="w-3.5 h-3.5 text-[#38BDF8] shrink-0" />
            {statusNote}
          </span>
          <span className="font-mono tabular-nums text-[#647182] shrink-0">
            {liveFps > 0 ? `${liveFps} FPS${getLoadedBackend() ? ` (${getLoadedBackend()})` : ''} · ` : ''}
            Entry: {zoneCounts.entry} · Exit: {zoneCounts.exit} · Saved: {savedCount}
            {ocrActiveCount > 0 ? ` · Reading ${ocrActiveCount} plate${ocrActiveCount === 1 ? '' : 's'}` : ''}
            {lastLatencyMs !== null ? ` · OCR ${lastLatencyMs} ms` : ''}
            {lighting ? ` · ${lighting}` : ''}
          </span>
        </div>
      )}

      {/* Main split: Canvas + Live Detections */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-stretch">
        <div className="xl:col-span-8 bg-[#11161D] border border-[#242E3A] rounded-xl overflow-hidden flex flex-col">
          <div className="px-4 py-3 border-b border-[#242E3A] flex flex-wrap items-center justify-between gap-3 text-xs text-[#8B98A8]">
            <div className="flex items-center gap-2 min-w-0">
              {(cameraActive || (liveTracking && isPlaying && liveFps > 0)) && (
                <span className="w-2 h-2 rounded-full bg-[#22C55E] shrink-0" aria-label="Live tracking active" />
              )}
              <span className="font-medium text-[#E6EDF3] truncate">{activeCameraName}</span>
              <span className="text-[#324052]" aria-hidden="true">·</span>
              <span className="truncate">{mediaFileName || (inputMode === 'webcam' ? 'Live Webcam' : 'No file selected')}</span>
              {liveFps > 0 && (
                <>
                  <span className="text-[#324052]" aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums text-[#22C55E] shrink-0">{liveFps} FPS</span>
                </>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-2.5">
              {(cameraActive || videoUrl || imageUrl) && (
                <>
                  <button
                    onClick={handleExportSnapshot}
                    className="inline-flex items-center gap-1 px-2 py-1 rounded text-xs text-[#8B98A8] hover:text-[#E6EDF3] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                    title="Download current frame with bounding boxes & plate overlay as PNG"
                  >
                    <Download className="w-3 h-3" />
                    Snapshot PNG
                  </button>
                  <button
                    onClick={() => {
                      const next = !dualLineEnabled;
                      setDualLineEnabled(next);
                      if (!next && zoneEditMode === 'exit') setZoneEditMode('none');
                    }}
                    className={`inline-flex items-center gap-1 px-2 py-1 rounded text-xs transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      dualLineEnabled ? 'bg-[#22C55E]/15 text-[#22C55E]' : 'text-[#8B98A8] hover:text-[#E6EDF3]'
                    }`}
                    title="Toggle separate Entry & Exit counting lines"
                  >
                    <SplitSquareVertical className="w-3 h-3" />
                    Dual Line
                  </button>
                  <button
                    onClick={() => {
                      const next = !roiEnabled;
                      setRoiEnabled(next);
                      if (next && roiPolygon.length < 3) setRoiPolygon(DEFAULT_ROI_POLYGON);
                    }}
                    className={`inline-flex items-center gap-1 px-2 py-1 rounded text-xs transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      roiEnabled ? 'bg-[#F59E0B]/15 text-[#F59E0B]' : 'text-[#8B98A8] hover:text-[#E6EDF3]'
                    }`}
                    title="Only count & OCR vehicles inside the Polygon ROI mask"
                  >
                    <Pentagon className="w-3 h-3" />
                    ROI Mask
                  </button>
                  <button
                    onClick={() => setAdjustingZone((v) => !v)}
                    className={`inline-flex items-center gap-1 px-2 py-1 rounded text-xs transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      adjustingZone
                        ? 'bg-[#38BDF8]/15 text-[#38BDF8]'
                        : 'text-[#8B98A8] hover:text-[#E6EDF3]'
                    }`}
                  >
                    <MoveVertical className="w-3 h-3" />
                    {adjustingZone ? 'Done editing' : 'Edit zones'}
                  </button>
                </>
              )}
              {!dualLineEnabled && (
                <button
                  onClick={() =>
                    setDirectionMode((m) =>
                      m === 'top-to-bottom-entry' ? 'bottom-to-top-entry' : 'top-to-bottom-entry',
                    )
                  }
                  className="text-xs text-[#38BDF8] hover:underline whitespace-nowrap shrink-0 cursor-pointer"
                >
                  Flip direction
                </button>
              )}
              <span className="font-mono tabular-nums text-[#647182]">
                {dualLineEnabled
                  ? `In ${Math.round(entryLineY * 100)}% / Out ${Math.round(exitLineY * 100)}%`
                  : `Zone Y: ${Math.round(entryLineY * 100)}%`}
              </span>
            </div>
          </div>

          {/* Inline Zone Editor Bar when editing Entry/Exit lines or Polygon ROI */}
          {adjustingZone && (cameraActive || videoUrl || imageUrl) && (
            <div className="px-4 py-2 bg-[#0B0F14] border-b border-[#242E3A] flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setZoneEditMode('entry')}
                  className={`px-2.5 py-1 rounded-md font-medium cursor-pointer ${
                    zoneEditMode === 'entry' ? 'bg-[#22C55E]/20 text-[#22C55E]' : 'text-[#8B98A8] hover:text-[#E6EDF3]'
                  }`}
                >
                  Move Entry Line
                </button>
                {dualLineEnabled && (
                  <button
                    type="button"
                    onClick={() => setZoneEditMode('exit')}
                    className={`px-2.5 py-1 rounded-md font-medium cursor-pointer ${
                      zoneEditMode === 'exit' ? 'bg-[#38BDF8]/20 text-[#38BDF8]' : 'text-[#8B98A8] hover:text-[#E6EDF3]'
                    }`}
                  >
                    Move Exit Line
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setRoiEnabled(true);
                    setZoneEditMode('roi');
                  }}
                  className={`px-2.5 py-1 rounded-md font-medium cursor-pointer ${
                    zoneEditMode === 'roi' ? 'bg-[#F59E0B]/20 text-[#F59E0B]' : 'text-[#8B98A8] hover:text-[#E6EDF3]'
                  }`}
                >
                  Edit ROI Polygon ({roiPolygon.length} pts)
                </button>
              </div>
              {zoneEditMode === 'roi' ? (
                <div className="flex items-center gap-2 text-[11px] text-[#8B98A8]">
                  <span>Drag corners or click to add points (max 10)</span>
                  <button
                    type="button"
                    onClick={() => setRoiPolygon(DEFAULT_ROI_POLYGON)}
                    className="px-2 py-0.5 rounded border border-[#242E3A] text-[#E6EDF3] hover:bg-[#161C24] cursor-pointer"
                  >
                    Reset
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setRoiPolygon([]);
                      setRoiEnabled(false);
                    }}
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-[#EF4444]/40 text-[#FCA5A5] hover:bg-[#EF4444]/10 cursor-pointer"
                  >
                    <Trash2 className="w-3 h-3" />
                    Clear
                  </button>
                </div>
              ) : (
                <span className="text-[11px] text-[#647182]">
                  Drag vertically on the video to position the {zoneEditMode === 'exit' ? 'Exit' : 'Entry'} line · auto-saved per camera
                </span>
              )}
            </div>
          )}

          <div
            onDragOver={(e) => {
              e.preventDefault();
              setIsDragOver(true);
            }}
            onDragLeave={() => setIsDragOver(false)}
            onDrop={(e) => {
              e.preventDefault();
              setIsDragOver(false);
              const dropped = e.dataTransfer.files?.[0];
              if (dropped) loadUploadedFile(dropped);
            }}
            className={`relative bg-[#070A0E] aspect-video flex items-center justify-center overflow-hidden transition-colors ${
              isDragOver ? 'ring-2 ring-inset ring-[#F59E0B] bg-[#161C24]' : ''
            }`}
          >
            {!cameraActive && !videoUrl && !imageUrl && (
              <div className="text-center px-6 space-y-3 z-10">
                <div className="w-12 h-12 rounded-xl bg-[#11161D] border border-[#242E3A] flex items-center justify-center mx-auto text-[#F59E0B]">
                  <Upload className="w-5 h-5" />
                </div>
                <p className="text-sm text-[#E6EDF3] font-medium">Drop a traffic video or image here</p>
                <p className="text-xs text-[#647182] max-w-sm mx-auto">
                  Supports MP4, WebM, MOV videos (up to 500 MB) and JPG, PNG, WebP photos, or start your live webcam.
                </p>
                <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                  <button
                    onClick={() => fileInputRef.current?.click()}
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-[#F59E0B] text-[#0B0F14] rounded-lg hover:bg-[#D97706] cursor-pointer"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    Choose Video or Image
                  </button>
                  <button
                    onClick={() => void startWebcam()}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium border border-[#242E3A] text-[#E6EDF3] rounded-lg hover:bg-[#161C24] cursor-pointer"
                  >
                    <Camera className="w-3.5 h-3.5" />
                    Start Webcam
                  </button>
                </div>
              </div>
            )}

            <video
              ref={videoRef}
              src={inputMode === 'video' ? videoUrl || undefined : undefined}
              playsInline
              muted={isMuted}
              preload="auto"
              onLoadedMetadata={() => {
                if (videoRef.current) {
                  setVideoDuration(videoRef.current.duration || 0);
                  setVideoTime(videoRef.current.currentTime || 0);
                  drawOverlay(overlays, videoRef.current.videoWidth, videoRef.current.videoHeight);
                }
              }}
              onTimeUpdate={() => {
                if (videoRef.current) setVideoTime(videoRef.current.currentTime);
              }}
              onPlay={() => setIsPlaying(true)}
              onPause={() => setIsPlaying(false)}
              onEnded={() => setIsPlaying(false)}
              onError={() => {
                if (inputMode === 'video' && videoUrl) {
                  setErrorMsg(
                    'Your browser could not decode this video file. Convert it to H.264 MP4 or WebM for browser playback.',
                  );
                }
              }}
              onClick={() => {
                if (inputMode === 'video' && videoUrl && !adjustingZone) {
                  void togglePlayPause();
                }
              }}
              className={`w-full h-full object-contain ${
                (inputMode === 'webcam' && cameraActive) || (inputMode === 'video' && videoUrl)
                  ? 'block cursor-pointer'
                  : 'hidden'
              }`}
            />

            {inputMode === 'image' && imageUrl && (
              <img
                ref={imageRef}
                src={imageUrl}
                alt="Traffic frame for ANPR analysis"
                referrerPolicy="no-referrer"
                onLoad={() => {
                  if (imageRef.current) {
                    drawOverlay(overlays, imageRef.current.naturalWidth, imageRef.current.naturalHeight);
                  }
                }}
                className="w-full h-full object-contain"
              />
            )}

            <canvas
              ref={overlayCanvasRef}
              onPointerDown={handleCanvasPointer}
              onPointerMove={handleCanvasPointer}
              onPointerUp={handleCanvasPointer}
              onPointerLeave={handleCanvasPointer}
              className={`absolute inset-0 w-full h-full object-contain touch-none ${
                adjustingZone && (cameraActive || videoUrl || imageUrl)
                  ? zoneEditMode === 'roi'
                    ? 'pointer-events-auto cursor-crosshair'
                    : 'pointer-events-auto cursor-ns-resize'
                  : 'pointer-events-none'
              }`}
            />
          </div>

          {/* Dedicated playback controls bar for uploaded video */}
          {inputMode === 'video' && videoUrl && (
            <div className="px-4 py-3 border-t border-[#242E3A] bg-[#0B0F14] flex flex-wrap items-center gap-2.5">
              <button
                onClick={() => void togglePlayPause()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-[#F59E0B] text-[#0B0F14] rounded-md hover:bg-[#D97706] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                aria-label={isPlaying ? 'Pause video' : 'Play video'}
              >
                {isPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                {isPlaying ? 'Pause' : 'Play'}
              </button>

              <div className="inline-flex items-center border border-[#242E3A] rounded-md overflow-hidden shrink-0">
                <button
                  onClick={() => handleStepFrame(-1)}
                  className="p-1.5 text-[#8B98A8] hover:text-[#E6EDF3] hover:bg-[#161C24] transition-colors cursor-pointer"
                  aria-label="Step back one frame"
                  title="Step back 1 frame"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                </button>
                <button
                  onClick={() => handleStepFrame(1)}
                  className="p-1.5 text-[#8B98A8] hover:text-[#E6EDF3] hover:bg-[#161C24] border-l border-[#242E3A] transition-colors cursor-pointer"
                  aria-label="Step forward one frame"
                  title="Step forward 1 frame"
                >
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              </div>

              <button
                onClick={handleRestartVideo}
                className="p-1.5 text-[#8B98A8] hover:text-[#E6EDF3] border border-[#242E3A] rounded-md transition-colors cursor-pointer"
                aria-label="Restart video"
                title="Restart"
              >
                <RotateCcw className="w-3.5 h-3.5" />
              </button>

              <div className="relative flex-1 min-w-[140px] flex items-center py-2">
                <input
                  type="range"
                  min={0}
                  max={videoDuration > 0 ? videoDuration : 1}
                  step={0.05}
                  value={Math.min(videoTime, videoDuration > 0 ? videoDuration : 1)}
                  onPointerDown={() => {
                    isScrubbingRef.current = true;
                  }}
                  onPointerUp={() => {
                    isScrubbingRef.current = false;
                  }}
                  onPointerCancel={() => {
                    isScrubbingRef.current = false;
                  }}
                  onChange={(e) => handleSeek(Number(e.target.value))}
                  aria-label="Seek video timeline"
                  className="w-full accent-[#38BDF8] cursor-pointer relative z-10"
                />
                {videoDuration > 0 && timelineMarkers.length > 0 && (
                  <div className="absolute left-0 right-0 bottom-0 h-2 pointer-events-none">
                    {timelineMarkers.map((marker, idx) => {
                      const pct = Math.max(0, Math.min(100, (marker.timeSec / videoDuration) * 100));
                      return (
                        <button
                          key={`${marker.plate}-${idx}`}
                          type="button"
                          onClick={() => handleSeek(marker.timeSec)}
                          title={`${formatSeconds(marker.timeSec)} · ${marker.plate}${marker.isAlert ? ' (Watchlist Alert)' : ''}`}
                          style={{ left: `${pct}%` }}
                          className={`pointer-events-auto absolute -translate-x-1/2 bottom-0 w-2 h-2 rounded-full transition-transform hover:scale-150 cursor-pointer ${
                            marker.isAlert ? 'bg-[#EF4444]' : 'bg-[#38BDF8]'
                          }`}
                          aria-label={`Jump to ${marker.plate} at ${formatSeconds(marker.timeSec)}`}
                        />
                      );
                    })}
                  </div>
                )}
              </div>

              <span className="font-mono tabular-nums text-xs text-[#8B98A8] whitespace-nowrap shrink-0">
                {formatSeconds(videoTime)} / {formatSeconds(videoDuration)}
              </span>

              <button
                onClick={handleCycleSpeed}
                className="px-2 py-1 text-xs font-mono tabular-nums border border-[#242E3A] text-[#E6EDF3] rounded-md hover:bg-[#161C24] whitespace-nowrap shrink-0 cursor-pointer"
                title="Playback speed (OCR skips automatically at 2x)"
              >
                {playbackRate}x
              </button>

              <button
                onClick={handleToggleMute}
                className="p-1.5 text-[#8B98A8] hover:text-[#E6EDF3] border border-[#242E3A] rounded-md transition-colors cursor-pointer"
                aria-label={isMuted ? 'Unmute video' : 'Mute video'}
              >
                {isMuted ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
              </button>
            </div>
          )}
        </div>

        {/* Current frame detections panel */}
        <div className="xl:col-span-4 bg-[#11161D] border border-[#242E3A] rounded-xl flex flex-col overflow-hidden">
          <div className="px-4 py-3 border-b border-[#242E3A] flex items-center justify-between">
            <h2 className="text-sm font-semibold text-[#E6EDF3]">Current Frame Results</h2>
            <span className="font-mono tabular-nums text-xs text-[#8B98A8]">{overlays.length} tracked</span>
          </div>

          <div className="flex-1 overflow-y-auto divide-y divide-[#242E3A] max-h-[420px]">
            {overlays.length === 0 ? (
              <div className="p-6 text-center text-xs text-[#647182]">
                Play a video or start the webcam for real-time tracking, or click Scan Frame to inspect a single photo.
              </div>
            ) : (
              overlays.map((item) => {
                const match =
                  item.watchlistMatch ||
                  (item.plateNormalized
                    ? watchlistMap.get(item.plateNormalized.toUpperCase().replace(/[^A-Z0-9]/g, ''))
                    : undefined);
                return (
                  <div
                    key={`track-${item.trackId}`}
                    className={`p-4 space-y-2 ${match?.listType === 'blacklist' ? 'bg-[#EF4444]/8' : ''}`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="text-xs text-[#8B98A8] font-mono tabular-nums">
                        Track #{item.trackId} · {item.category} ({Math.round(item.vehicleConfidence * 100)}%)
                      </div>
                      <StatusText status={item.validationStatus} />
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <PlateDisplay
                        plateNumber={item.plateNormalized || (liveTracking && liveOcrEnabled ? 'SCANNING...' : 'UNREADABLE')}
                        plateFormat={item.plateFormat}
                        compact
                      />
                      <span className="font-mono tabular-nums text-xs text-[#8B98A8]">
                        OCR {Math.round(item.ocrConfidence * 100)}%
                      </span>
                    </div>
                    {match && (
                      <div
                        className={`text-[11px] font-medium flex items-center gap-1.5 ${
                          match.listType === 'blacklist'
                            ? 'text-[#FCA5A5]'
                            : match.listType === 'watch'
                              ? 'text-[#FCD34D]'
                              : 'text-[#86EFAC]'
                        }`}
                      >
                        <ShieldAlert className="w-3 h-3 shrink-0" />
                        <span className="uppercase">{match.listType}:</span>
                        <span className="truncate">{match.label}</span>
                      </div>
                    )}
                    <p className="text-[11px] text-[#647182] capitalize">
                      {item.plateFormat} · Direction: {item.direction} · {item.readability}
                      {item.voteCount && item.voteCount >= 1
                        ? ` · ${item.voteCount} vote${item.voteCount === 1 ? '' : 's'}`
                        : ''}
                    </p>
                  </div>
                );
              })
            )}
          </div>

          {/* Real ground-truth evaluation logger */}
          {overlays.length > 0 && (
            <div className="p-4 border-t border-[#242E3A] bg-[#0B0F14]/60 space-y-2.5">
              <p className="text-xs font-medium text-[#8B98A8]">Log ground-truth check (first vehicle)</p>
              <div className="flex items-center gap-2">
                <input
                  value={gtPlate}
                  onChange={(e) => setGtPlate(e.target.value.toUpperCase())}
                  placeholder="True plate e.g. GJ01AB1234"
                  maxLength={20}
                  className="flex-1 min-w-0 bg-[#11161D] border border-[#242E3A] rounded-lg px-2.5 py-1.5 text-xs plate-mono text-[#E6EDF3] placeholder:text-[#647182] focus:outline-none focus:border-[#38BDF8]"
                />
                <select
                  value={gtCategory}
                  onChange={(e) => setGtCategory(e.target.value as VehicleCategory)}
                  className="bg-[#11161D] border border-[#242E3A] rounded-lg px-2 py-1.5 text-xs text-[#E6EDF3]"
                >
                  <option value="Car">Car</option>
                  <option value="Motorcycle">Motorcycle</option>
                  <option value="Bus">Bus</option>
                  <option value="Truck">Truck</option>
                  <option value="Auto-Rickshaw">Auto-Rickshaw</option>
                  <option value="Other">Other</option>
                </select>
              </div>
              <button
                onClick={() => void handleLogGroundTruth()}
                disabled={!gtPlate.trim()}
                className="w-full py-1.5 text-xs font-medium border border-[#242E3A] text-[#E6EDF3] rounded-lg hover:bg-[#161C24] disabled:opacity-40 cursor-pointer"
              >
                Record Evaluation Sample
              </button>
              {evalSavedMsg && <p className="text-[11px] text-[#22C55E]">{evalSavedMsg}</p>}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
