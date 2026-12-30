import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  increment,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import type { User } from 'firebase/auth';
import { db, handleFirestoreError, OperationType } from '@/src/lib/firebase';
import { buildVehicleDocId, validateIndianPlate } from '@/src/lib/indianPlate';
import { purgeLocalCropsOlderThan } from '@/src/lib/indexedDb';
import type {
  ActiveTrackOverlay,
  AuditEventType,
  AuditLogRecord,
  CameraRecord,
  CameraSourceType,
  CameraStatus,
  DetectionRecord,
  DirectionMode,
  EvalCaseRecord,
  PreprocessMode,
  SystemSettingsRecord,
  VehicleCategory,
  VehicleRecord,
} from '@/src/types/anpr';

// Verbatim blueprint constraints mirrored on the client
const MAX_NAME = 80;
const MAX_LOCATION = 120;
const MAX_SOURCE_LABEL = 180;
const MAX_SUMMARY = 240;
const MAX_PLATE = 20;
const MAX_RAW_OCR = 40;

export const DEFAULT_SETTINGS: Omit<SystemSettingsRecord, 'ownerId' | 'updatedAt'> = {
  detectionThreshold: 0.45,
  ocrThreshold: 0.6,
  duplicateCooldownSec: 60,
  frameSkipIntervalSec: 2.5,
  processingWidth: 960,
  retentionDays: 30,
  defaultPreprocessMode: 'grayscale',
  saveUnverifiedPlates: true,
};

function sanitizeIdPart(raw: string, maxLen = 64): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, maxLen);
  return cleaned || `id_${Date.now()}`;
}

export function generateDocId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 8);
  return `${prefix}_${Date.now()}_${rand}`.replace(/[^a-zA-Z0-9_-]/g, '');
}

export async function ensureOperatorProfileAndDefaults(user: User): Promise<void> {
  const uid = user.uid;
  const profilePath = `users/${uid}/private/profile`;
  try {
    const profileRef = doc(db, 'users', uid, 'private', 'profile');
    const existing = await getDoc(profileRef);
    const displayName = (user.displayName || user.email?.split('@')[0] || 'Operator').slice(0, 120);
    const email = (user.email || 'operator@local.invalid').slice(0, 200);
    if (!existing.exists()) {
      await setDoc(profileRef, {
        uid,
        displayName,
        email,
        role: 'operator',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(profileRef, {
        displayName,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, profilePath);
  }

  // Ensure default settings document exists
  const settingsPath = `users/${uid}/settings/default`;
  try {
    const settingsRef = doc(db, 'users', uid, 'settings', 'default');
    const sSnap = await getDoc(settingsRef);
    if (!sSnap.exists()) {
      await setDoc(settingsRef, {
        ownerId: uid,
        ...DEFAULT_SETTINGS,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, settingsPath);
  }
}

export async function createAuditLog(
  uid: string,
  eventType: AuditEventType,
  summary: string,
  targetId: string,
): Promise<void> {
  const logId = generateDocId('log');
  const path = `users/${uid}/auditLogs/${logId}`;
  try {
    await setDoc(doc(db, 'users', uid, 'auditLogs', logId), {
      ownerId: uid,
      eventType,
      summary: summary.slice(0, MAX_SUMMARY) || 'System event',
      targetId: targetId.slice(0, 128),
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function saveSettings(
  uid: string,
  next: Omit<SystemSettingsRecord, 'ownerId' | 'updatedAt'>,
): Promise<void> {
  const path = `users/${uid}/settings/default`;
  const payload = {
    ownerId: uid,
    detectionThreshold: Math.max(0.15, Math.min(0.95, Number(next.detectionThreshold))),
    ocrThreshold: Math.max(0.15, Math.min(0.95, Number(next.ocrThreshold))),
    duplicateCooldownSec: Math.max(5, Math.min(3600, Math.round(next.duplicateCooldownSec))),
    frameSkipIntervalSec: Math.max(1, Math.min(30, Number(next.frameSkipIntervalSec))),
    processingWidth: [640, 960, 1280].includes(next.processingWidth) ? next.processingWidth : 960,
    retentionDays: Math.max(1, Math.min(365, Math.round(next.retentionDays))),
    defaultPreprocessMode: (['original', 'denoise', 'grayscale', 'adaptive', 'sharpened'].includes(next.defaultPreprocessMode)
      ? next.defaultPreprocessMode
      : 'grayscale') as PreprocessMode,
    saveUnverifiedPlates: Boolean(next.saveUnverifiedPlates),
    updatedAt: serverTimestamp(),
  };

  try {
    const ref = doc(db, 'users', uid, 'settings', 'default');
    const existing = await getDoc(ref);
    if (!existing.exists()) {
      await setDoc(ref, payload);
    } else {
      await updateDoc(ref, payload);
    }
    await createAuditLog(
      uid,
      'settings_updated',
      `Updated detection (${Math.round(payload.detectionThreshold * 100)}%), OCR (${Math.round(payload.ocrThreshold * 100)}%), cooldown ${payload.duplicateCooldownSec}s, retention ${payload.retentionDays}d.`,
      'default',
    );
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export interface CameraInput {
  cameraCode: string;
  name: string;
  location: string;
  sourceType: CameraSourceType;
  sourceLabel: string;
  hasCredentials: boolean;
  status: CameraStatus;
  entryLineY: number;
  directionMode: DirectionMode;
}

/**
 * Strips embedded RTSP credentials before persisting or displaying source labels.
 */
export function redactSourceLabel(raw: string): { label: string; hadCredentials: boolean } {
  const trimmed = raw.trim();
  const match = trimmed.match(/^([a-zA-Z]+:\/\/)([^@/]+@)(.+)$/);
  if (match) {
    return {
      label: `${match[1]}***@${match[3]}`.slice(0, MAX_SOURCE_LABEL),
      hadCredentials: true,
    };
  }
  return {
    label: trimmed.slice(0, MAX_SOURCE_LABEL) || 'Browser Media Device',
    hadCredentials: false,
  };
}

export async function createCamera(uid: string, input: CameraInput): Promise<CameraRecord> {
  const id = generateDocId('cam');
  const path = `users/${uid}/cameras/${id}`;
  const redacted = redactSourceLabel(input.sourceLabel);
  const code = sanitizeIdPart(input.cameraCode.toUpperCase(), 32);
  const status: CameraStatus = input.sourceType === 'rtsp' ? 'edge-only' : input.status;
  const payload = {
    ownerId: uid,
    cameraCode: code,
    name: input.name.trim().slice(0, MAX_NAME) || 'Traffic Camera',
    location: input.location.trim().slice(0, MAX_LOCATION) || 'Unspecified Gate',
    sourceType: input.sourceType,
    sourceLabel: redacted.label,
    hasCredentials: input.hasCredentials || redacted.hadCredentials,
    status,
    entryLineY: Math.max(0.1, Math.min(0.9, Number(input.entryLineY))),
    directionMode: input.directionMode,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  try {
    await setDoc(doc(db, 'users', uid, 'cameras', id), payload);
    await createAuditLog(uid, 'camera_created', `Added camera ${code} (${payload.name}) at ${payload.location}.`, id);
    return { id, ...payload };
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function updateCamera(
  uid: string,
  cameraId: string,
  updates: Partial<CameraInput>,
): Promise<void> {
  const safeId = sanitizeIdPart(cameraId, 128);
  const path = `users/${uid}/cameras/${safeId}`;
  const body: Record<string, unknown> = { updatedAt: serverTimestamp() };
  if (updates.name !== undefined) body.name = updates.name.trim().slice(0, MAX_NAME) || 'Traffic Camera';
  if (updates.location !== undefined) body.location = updates.location.trim().slice(0, MAX_LOCATION) || 'Unspecified';
  if (updates.sourceType !== undefined) body.sourceType = updates.sourceType;
  if (updates.sourceLabel !== undefined) {
    const r = redactSourceLabel(updates.sourceLabel);
    body.sourceLabel = r.label;
    if (r.hadCredentials) body.hasCredentials = true;
  }
  if (updates.hasCredentials !== undefined && !body.hasCredentials) body.hasCredentials = updates.hasCredentials;
  if (updates.status !== undefined) body.status = updates.status;
  if (updates.entryLineY !== undefined) body.entryLineY = Math.max(0.1, Math.min(0.9, Number(updates.entryLineY)));
  if (updates.directionMode !== undefined) body.directionMode = updates.directionMode;

  try {
    await updateDoc(doc(db, 'users', uid, 'cameras', safeId), body);
    await createAuditLog(uid, 'camera_updated', `Updated camera settings for ${safeId}.`, safeId);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function removeCamera(uid: string, cameraId: string, cameraName: string): Promise<void> {
  const safeId = sanitizeIdPart(cameraId, 128);
  const path = `users/${uid}/cameras/${safeId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'cameras', safeId));
    await createAuditLog(uid, 'camera_deleted', `Removed camera ${cameraName}.`, safeId);
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

/**
 * Atomically saves a detection record and upserts the unique vehicle document.
 */
export async function saveDetectionAtomic(
  uid: string,
  overlay: ActiveTrackOverlay,
  cameraId: string,
  cameraName: string,
  hasLocalCrop: boolean,
): Promise<string> {
  const detectionId = generateDocId('det');
  const plateNormalized = overlay.plateNormalized.slice(0, MAX_PLATE);
  const vehicleKey = buildVehicleDocId(plateNormalized, `${cameraId}_t${overlay.trackId}`);
  const safeCameraId = sanitizeIdPart(cameraId, 128);
  const path = `users/${uid}/detections/${detectionId}`;

  try {
    const vehicleRef = doc(db, 'users', uid, 'vehicles', vehicleKey);
    const vehicleSnap = await getDoc(vehicleRef);
    const batch = writeBatch(db);

    const plateDisplay = (plateNormalized || 'UNREADABLE').slice(0, MAX_PLATE);
    const detRef = doc(db, 'users', uid, 'detections', detectionId);

    batch.set(detRef, {
      ownerId: uid,
      vehicleKey,
      plateNumber: plateDisplay,
      rawOcrText: (overlay.plateRaw || '').slice(0, MAX_RAW_OCR),
      plateFormat: overlay.plateFormat,
      stateCode: (overlay.stateCode || '').slice(0, 8),
      cameraId: safeCameraId,
      cameraName: cameraName.slice(0, MAX_NAME),
      category: overlay.category,
      direction: overlay.direction,
      trackId: overlay.trackId,
      vehicleConfidence: Number(overlay.vehicleConfidence.toFixed(3)),
      ocrConfidence: Number(overlay.ocrConfidence.toFixed(3)),
      validationStatus: overlay.validationStatus,
      readability: overlay.readability,
      boxYmin: Math.round(overlay.box[0]),
      boxXmin: Math.round(overlay.box[1]),
      boxYmax: Math.round(overlay.box[2]),
      boxXmax: Math.round(overlay.box[3]),
      hasLocalCrop,
      operatorEdited: false,
      detectedAt: serverTimestamp(),
    });

    if (!vehicleSnap.exists()) {
      batch.set(vehicleRef, {
        ownerId: uid,
        plateNumber: plateDisplay,
        normalizedPlate: (plateNormalized || `TRK${overlay.trackId}`).replace(/[^A-Z0-9]/g, '').slice(0, MAX_PLATE),
        plateFormat: overlay.plateFormat,
        stateCode: (overlay.stateCode || '').slice(0, 8),
        category: overlay.category,
        validationStatus: overlay.validationStatus,
        bestConfidence: Number(Math.max(overlay.ocrConfidence, overlay.vehicleConfidence * 0.5).toFixed(3)),
        visitCount: 1,
        lastCameraId: safeCameraId,
        lastCameraName: cameraName.slice(0, MAX_NAME),
        operatorEdited: false,
        firstSeenAt: serverTimestamp(),
        lastSeenAt: serverTimestamp(),
      });
    } else {
      const prev = vehicleSnap.data() as VehicleRecord;
      const nextBest = Math.max(prev.bestConfidence || 0, overlay.ocrConfidence);
      const upgradeStatus = prev.operatorEdited
        ? prev.validationStatus
        : overlay.validationStatus === 'verified'
          ? 'verified'
          : prev.validationStatus;
      batch.update(vehicleRef, {
        visitCount: increment(1),
        bestConfidence: Number(nextBest.toFixed(3)),
        validationStatus: upgradeStatus,
        lastCameraId: safeCameraId,
        lastCameraName: cameraName.slice(0, MAX_NAME),
        lastSeenAt: serverTimestamp(),
      });
    }

    await batch.commit();
    return detectionId;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

/**
 * Operator manual correction for a misread license plate.
 * Updates detection, updates or creates the corrected vehicle entry, and logs an audit entry.
 */
export async function correctDetectionPlate(
  uid: string,
  detection: DetectionRecord,
  newPlateInput: string,
  ocrThreshold: number,
): Promise<void> {
  const validated = validateIndianPlate(newPlateInput, 1.0, ocrThreshold);
  if (validated.normalizedPlate.length < 4) {
    throw new Error('Corrected plate must contain at least 4 alphanumeric characters.');
  }

  const detRef = doc(db, 'users', uid, 'detections', detection.id);
  const newVehicleKey = buildVehicleDocId(validated.normalizedPlate, detection.id);
  const vehicleRef = doc(db, 'users', uid, 'vehicles', newVehicleKey);
  const path = `users/${uid}/detections/${detection.id}`;

  try {
    const vSnap = await getDoc(vehicleRef);
    const batch = writeBatch(db);
    const nextStatus = validated.validationStatus === 'rejected' ? 'review' : validated.validationStatus;

    batch.update(detRef, {
      plateNumber: validated.normalizedPlate.slice(0, MAX_PLATE),
      plateFormat: validated.plateFormat,
      stateCode: validated.stateCode.slice(0, 8),
      vehicleKey: newVehicleKey,
      validationStatus: nextStatus,
      operatorEdited: true,
    });

    if (!vSnap.exists()) {
      batch.set(vehicleRef, {
        ownerId: uid,
        plateNumber: validated.normalizedPlate.slice(0, MAX_PLATE),
        normalizedPlate: validated.normalizedPlate.slice(0, MAX_PLATE),
        plateFormat: validated.plateFormat,
        stateCode: validated.stateCode.slice(0, 8),
        category: detection.category,
        validationStatus: nextStatus,
        bestConfidence: 1,
        visitCount: 1,
        lastCameraId: detection.cameraId,
        lastCameraName: detection.cameraName,
        operatorEdited: true,
        firstSeenAt: serverTimestamp(),
        lastSeenAt: serverTimestamp(),
      });
    } else {
      batch.update(vehicleRef, {
        plateFormat: validated.plateFormat,
        stateCode: validated.stateCode.slice(0, 8),
        validationStatus: nextStatus,
        operatorEdited: true,
        lastSeenAt: serverTimestamp(),
      });
    }

    const logId = generateDocId('log');
    batch.set(doc(db, 'users', uid, 'auditLogs', logId), {
      ownerId: uid,
      eventType: 'plate_edited',
      summary: `Corrected plate from "${detection.plateNumber || 'UNREADABLE'}" to "${validated.normalizedPlate}".`,
      targetId: detection.id,
      createdAt: serverTimestamp(),
    });

    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function logEvaluationCase(
  uid: string,
  params: {
    cameraId: string;
    groundTruthPlate: string;
    predictedPlate: string;
    groundTruthCategory: VehicleCategory;
    predictedCategory: VehicleCategory;
    ocrConfidence: number;
    latencyMs: number;
  },
): Promise<EvalCaseRecord> {
  const id = generateDocId('eval');
  const gtClean = params.groundTruthPlate.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, MAX_PLATE);
  const predClean = params.predictedPlate.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, MAX_PLATE);
  const exactMatch = gtClean.length > 0 && gtClean === predClean;
  const categoryMatch = params.groundTruthCategory === params.predictedCategory;
  const payload = {
    ownerId: uid,
    cameraId: sanitizeIdPart(params.cameraId, 128),
    groundTruthPlate: gtClean,
    predictedPlate: predClean,
    groundTruthCategory: params.groundTruthCategory,
    predictedCategory: params.predictedCategory,
    ocrConfidence: Number(Math.max(0, Math.min(1, params.ocrConfidence)).toFixed(3)),
    exactMatch,
    categoryMatch,
    latencyMs: Math.max(0, Math.round(params.latencyMs)),
    createdAt: serverTimestamp(),
  };

  try {
    await setDoc(doc(db, 'users', uid, 'evalCases', id), payload);
    await createAuditLog(
      uid,
      'evaluation_logged',
      `Evaluated GT "${gtClean || 'NONE'}" vs Pred "${predClean || 'NONE'}" (${exactMatch ? 'exact match' : 'mismatch'}).`,
      id,
    );
    return { id, ...payload };
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `users/${uid}/evalCases/${id}`);
  }
}

export async function purgeOldDetections(uid: string, retentionDays: number): Promise<number> {
  const cutoffDate = new Date(Date.now() - retentionDays * 24 * 60 * 60 * 1000);
  const path = `users/${uid}/detections`;
  let deletedCount = 0;
  try {
    const q = query(
      collection(db, 'users', uid, 'detections'),
      where('detectedAt', '<', cutoffDate),
      limit(150),
    );
    const snap = await getDocs(q);
    if (!snap.empty) {
      const batch = writeBatch(db);
      snap.forEach((docSnap) => {
        batch.delete(docSnap.ref);
        deletedCount += 1;
      });
      await batch.commit();
    }
    const localPurged = await purgeLocalCropsOlderThan(cutoffDate.getTime());
    await createAuditLog(
      uid,
      'retention_purge',
      `Purged ${deletedCount} cloud records and ${localPurged} local snapshots older than ${retentionDays} days.`,
      'retention',
    );
    return deletedCount;
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function fetchDetectionsOnce(uid: string, maxRows = 200): Promise<DetectionRecord[]> {
  const path = `users/${uid}/detections`;
  try {
    const q = query(
      collection(db, 'users', uid, 'detections'),
      orderBy('detectedAt', 'desc'),
      limit(maxRows),
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<DetectionRecord, 'id'>) }));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function fetchAuditLogsOnce(uid: string, maxRows = 100): Promise<AuditLogRecord[]> {
  const path = `users/${uid}/auditLogs`;
  try {
    const q = query(
      collection(db, 'users', uid, 'auditLogs'),
      orderBy('createdAt', 'desc'),
      limit(maxRows),
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<AuditLogRecord, 'id'>) }));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function createWatchlistEntry(
  uid: string,
  input: {
    plateNumber: string;
    label: string;
    listType: 'blacklist' | 'watch' | 'vip';
    reason: string;
    alertEnabled: boolean;
  },
): Promise<string> {
  const normalizedPlate = input.plateNumber.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 20);
  if (normalizedPlate.length < 4) {
    throw new Error('Enter a valid registration number (at least 4 alphanumeric characters).');
  }
  const entryId = sanitizeIdPart(`wl_${normalizedPlate}`, 64);
  const path = `users/${uid}/watchlist/${entryId}`;
  const label = (input.label.trim() || normalizedPlate).slice(0, 80);
  const reason = input.reason.trim().slice(0, 200);
  try {
    const ref = doc(db, 'users', uid, 'watchlist', entryId);
    const existing = await getDoc(ref);
    if (existing.exists()) {
      await updateDoc(ref, {
        label,
        listType: input.listType,
        reason,
        alertEnabled: input.alertEnabled,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        ownerId: uid,
        normalizedPlate,
        label,
        listType: input.listType,
        reason,
        alertEnabled: input.alertEnabled,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    await createAuditLog(
      uid,
      'watchlist_created',
      `Added ${normalizedPlate} to ${input.listType.toUpperCase()} watchlist (${label}).`,
      entryId,
    );
    return entryId;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function updateWatchlistAlert(
  uid: string,
  entryId: string,
  data: { label: string; listType: 'blacklist' | 'watch' | 'vip'; reason: string; alertEnabled: boolean },
): Promise<void> {
  const path = `users/${uid}/watchlist/${entryId}`;
  try {
    await updateDoc(doc(db, 'users', uid, 'watchlist', entryId), {
      label: data.label.trim().slice(0, 80),
      listType: data.listType,
      reason: data.reason.trim().slice(0, 200),
      alertEnabled: data.alertEnabled,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function deleteWatchlistEntry(uid: string, entryId: string, normalizedPlate: string): Promise<void> {
  const path = `users/${uid}/watchlist/${entryId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'watchlist', entryId));
    await createAuditLog(
      uid,
      'watchlist_deleted',
      `Removed ${normalizedPlate} from watchlist.`,
      entryId,
    );
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

