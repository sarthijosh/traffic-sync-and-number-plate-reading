export type VehicleCategory =
  | 'Car'
  | 'Motorcycle'
  | 'Bus'
  | 'Truck'
  | 'Auto-Rickshaw'
  | 'Other';

export type PlateFormat =
  | 'Standard State'
  | 'BH Series'
  | 'Commercial Yellow'
  | 'EV Green'
  | 'Temporary'
  | 'Legacy / Special'
  | 'Unverified';

export type ValidationStatus = 'verified' | 'review' | 'rejected';

export type ReadabilityFlag = 'clear' | 'low-light' | 'blurred' | 'partial';

export type PlateColorHint =
  | 'white'
  | 'yellow'
  | 'green'
  | 'red'
  | 'black'
  | 'blue'
  | 'unknown';

export type CameraSourceType = 'webcam' | 'video' | 'rtsp';
export type CameraStatus = 'active' | 'idle' | 'offline' | 'edge-only';
export type MovementDirection = 'entry' | 'exit' | 'unknown';
export type DirectionMode = 'top-to-bottom-entry' | 'bottom-to-top-entry';

export interface NormalizedPoint {
  x: number; // 0..1 ratio of frame width
  y: number; // 0..1 ratio of frame height
}

export interface ZoneConfig {
  entryLineY: number;
  exitLineY: number;
  dualLineEnabled: boolean;
  directionMode: DirectionMode;
  roiPolygon: NormalizedPoint[];
  roiEnabled: boolean;
}

export type PreprocessMode =
  | 'original'
  | 'denoise'
  | 'grayscale'
  | 'adaptive'
  | 'sharpened';

export type AuditEventType =
  | 'detection_saved'
  | 'plate_edited'
  | 'camera_created'
  | 'camera_updated'
  | 'camera_deleted'
  | 'retention_purge'
  | 'settings_updated'
  | 'evaluation_logged'
  | 'watchlist_alert'
  | 'watchlist_created'
  | 'watchlist_deleted';

export type WatchlistListType = 'blacklist' | 'watch' | 'vip';

export interface WatchlistEntry {
  id: string;
  ownerId: string;
  normalizedPlate: string;
  label: string;
  listType: WatchlistListType;
  reason: string;
  alertEnabled: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export type NavSection =
  | 'overview'
  | 'live'
  | 'vehicles'
  | 'plates'
  | 'history'
  | 'analytics'
  | 'cameras'
  | 'logs'
  | 'settings'
  | 'blueprint';

export interface AnalyzedPlate {
  detected: boolean;
  rawText: string;
  ocrConfidence: number;
  box: [number, number, number, number]; // [ymin, xmin, ymax, xmax] in 0..1000
  plateColorHint: PlateColorHint;
  readability: ReadabilityFlag;
}

export interface AnalyzedVehicle {
  category: VehicleCategory;
  confidence: number;
  box: [number, number, number, number]; // [ymin, xmin, ymax, xmax] in 0..1000
  plate: AnalyzedPlate;
}

export interface AnalyzeApiResponse {
  vehicles: AnalyzedVehicle[];
  lightingCondition: string;
  processingMs: number;
}

export interface ReadPlateApiResponse {
  plate: AnalyzedPlate;
  processingMs: number;
}

export interface ReadPlatesBatchApiResponse {
  results: Array<{
    trackId: number;
    plate: AnalyzedPlate;
  }>;
  processingMs: number;
}

export interface OperatorProfileDoc {
  uid: string;
  displayName: string;
  email: string;
  role: 'operator';
  createdAt: unknown;
  updatedAt: unknown;
}

export interface CameraRecord {
  id: string;
  ownerId: string;
  cameraCode: string;
  name: string;
  location: string;
  sourceType: CameraSourceType;
  sourceLabel: string;
  hasCredentials: boolean;
  status: CameraStatus;
  entryLineY: number;
  directionMode: DirectionMode;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface VehicleRecord {
  id: string;
  ownerId: string;
  plateNumber: string;
  normalizedPlate: string;
  plateFormat: PlateFormat;
  stateCode: string;
  category: VehicleCategory;
  validationStatus: ValidationStatus;
  bestConfidence: number;
  visitCount: number;
  lastCameraId: string;
  lastCameraName: string;
  operatorEdited: boolean;
  firstSeenAt?: unknown;
  lastSeenAt?: unknown;
}

export interface DetectionRecord {
  id: string;
  ownerId: string;
  vehicleKey: string;
  plateNumber: string;
  rawOcrText: string;
  plateFormat: PlateFormat;
  stateCode: string;
  cameraId: string;
  cameraName: string;
  category: VehicleCategory;
  direction: MovementDirection;
  trackId: number;
  vehicleConfidence: number;
  ocrConfidence: number;
  validationStatus: ValidationStatus;
  readability: ReadabilityFlag;
  boxYmin: number;
  boxXmin: number;
  boxYmax: number;
  boxXmax: number;
  hasLocalCrop: boolean;
  operatorEdited: boolean;
  detectedAt?: unknown;
}

export interface AuditLogRecord {
  id: string;
  ownerId: string;
  eventType: AuditEventType;
  summary: string;
  targetId: string;
  createdAt?: unknown;
}

export interface SystemSettingsRecord {
  ownerId: string;
  detectionThreshold: number;
  ocrThreshold: number;
  duplicateCooldownSec: number;
  frameSkipIntervalSec: number;
  processingWidth: number;
  retentionDays: number;
  defaultPreprocessMode: PreprocessMode;
  saveUnverifiedPlates: boolean;
  updatedAt?: unknown;
}

export interface EvalCaseRecord {
  id: string;
  ownerId: string;
  cameraId: string;
  groundTruthPlate: string;
  predictedPlate: string;
  groundTruthCategory: VehicleCategory;
  predictedCategory: VehicleCategory;
  ocrConfidence: number;
  exactMatch: boolean;
  categoryMatch: boolean;
  latencyMs: number;
  createdAt?: unknown;
}

export interface ActiveTrackOverlay {
  trackId: number;
  category: VehicleCategory;
  vehicleConfidence: number;
  box: [number, number, number, number];
  direction: MovementDirection;
  plateRaw: string;
  plateNormalized: string;
  plateFormat: PlateFormat;
  stateCode: string;
  ocrConfidence: number;
  validationStatus: ValidationStatus;
  readability: ReadabilityFlag;
  plateBox: [number, number, number, number];
  plateColorHint: PlateColorHint;
  savedDetectionId?: string;
  voteCount?: number;
  watchlistMatch?: {
    listType: WatchlistListType;
    label: string;
    reason: string;
  };
}

export interface LocalCropBundle {
  detectionId: string;
  vehicleDataUrl: string;
  plateDataUrl: string;
  savedAtMs: number;
}
