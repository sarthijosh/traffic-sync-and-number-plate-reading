import type {
  ActiveTrackOverlay,
  AnalyzedPlate,
  AnalyzedVehicle,
  DirectionMode,
  MovementDirection,
  NormalizedPoint,
  PlateColorHint,
  PlateFormat,
  ReadabilityFlag,
  ValidationStatus,
  VehicleCategory,
} from '@/src/types/anpr';
import { pointInPolygon } from '@/src/lib/geometry';
import { validateIndianPlate } from '@/src/lib/indianPlate';
import type { LocalVehicleBox } from '@/src/lib/realtimeDetector';

export interface DualLineConfig {
  enabled: boolean;
  exitLineRatio: number;
}

interface TrackState {
  trackId: number;
  category: VehicleCategory;
  confidence: number;
  box: [number, number, number, number];
  centroidX: number;
  centroidY: number;
  prevCentroidY: number;
  vx: number;
  vy: number;
  crossedLine: boolean;
  crossedEntryLine: boolean;
  crossedExitLine: boolean;
  direction: MovementDirection;
  lastSeenMs: number;
  plateRaw: string;
  plateNormalized: string;
  plateFormat: PlateFormat;
  stateCode: string;
  ocrConfidence: number;
  validationStatus: ValidationStatus;
  readability: ReadabilityFlag;
  plateBox: [number, number, number, number];
  plateColorHint: PlateColorHint;
  ocrAttempts: number;
  ocrInFlight: boolean;
  lastOcrAtMs: number;
  plateVotes: Map<string, { count: number; totalConf: number }>;
  voteCount: number;
  savedDetectionId?: string;
}

function iou(
  a: [number, number, number, number],
  b: [number, number, number, number],
): number {
  const y1 = Math.max(a[0], b[0]);
  const x1 = Math.max(a[1], b[1]);
  const y2 = Math.min(a[2], b[2]);
  const x2 = Math.min(a[3], b[3]);
  const inter = Math.max(0, y2 - y1) * Math.max(0, x2 - x1);
  if (inter <= 0) return 0;
  const areaA = Math.max(1, (a[2] - a[0]) * (a[3] - a[1]));
  const areaB = Math.max(1, (b[2] - b[0]) * (b[3] - b[1]));
  return inter / (areaA + areaB - inter);
}

function centroid(box: [number, number, number, number]): { x: number; y: number } {
  return {
    x: (box[1] + box[3]) / 2,
    y: (box[0] + box[2]) / 2,
  };
}

function smoothBox(
  prev: [number, number, number, number],
  next: [number, number, number, number],
  alpha = 0.58,
): [number, number, number, number] {
  return [
    prev[0] + (next[0] - prev[0]) * alpha,
    prev[1] + (next[1] - prev[1]) * alpha,
    prev[2] + (next[2] - prev[2]) * alpha,
    prev[3] + (next[3] - prev[3]) * alpha,
  ];
}

function toOverlay(track: TrackState): ActiveTrackOverlay {
  return {
    trackId: track.trackId,
    category: track.category,
    vehicleConfidence: track.confidence,
    box: track.box,
    direction: track.direction,
    plateRaw: track.plateRaw,
    plateNormalized: track.plateNormalized,
    plateFormat: track.plateFormat,
    stateCode: track.stateCode,
    ocrConfidence: track.ocrConfidence,
    validationStatus: track.validationStatus,
    readability: track.readability,
    plateBox: track.plateBox,
    plateColorHint: track.plateColorHint,
    savedDetectionId: track.savedDetectionId,
    voteCount: track.voteCount,
  };
}

/**
 * ByteTrack-inspired IoU + centroid tracker with exponential box smoothing,
 * persistent OCR plate caching across live video frames, and Entry/Exit line counting.
 */
export class VehicleTracker {
  private nextId = 1;
  private tracks = new Map<number, TrackState>();
  public entryCount = 0;
  public exitCount = 0;

  public reset() {
    this.tracks.clear();
    this.nextId = 1;
    this.entryCount = 0;
    this.exitCount = 0;
  }

  private matchOrCreate(
    box: [number, number, number, number],
    category: VehicleCategory,
    confidence: number,
    entryLineRatio: number,
    directionMode: DirectionMode,
    nowMs: number,
    usedTrackIds: Set<number>,
    smooth: boolean,
    dualLine?: DualLineConfig,
  ): TrackState {
    const lineY = entryLineRatio * 1000;
    const exitLineY = (dualLine?.exitLineRatio ?? entryLineRatio) * 1000;
    const c = centroid(box);
    let bestId: number | null = null;
    let bestScore = 0;

    for (const [id, tr] of this.tracks.entries()) {
      if (usedTrackIds.has(id)) continue;
      // Predict slightly ahead using velocity for fast-moving traffic
      const dt = Math.min(0.4, Math.max(0, (nowMs - tr.lastSeenMs) / 1000));
      const predBox: [number, number, number, number] = [
        tr.box[0] + tr.vy * dt,
        tr.box[1] + tr.vx * dt,
        tr.box[2] + tr.vy * dt,
        tr.box[3] + tr.vx * dt,
      ];
      const overlap = Math.max(iou(box, tr.box), iou(box, predBox));
      const dist = Math.hypot(c.x - (tr.centroidX + tr.vx * dt), c.y - (tr.centroidY + tr.vy * dt));
      const score = overlap > 0.14 ? overlap : dist < 130 ? 0.14 * (1 - dist / 130) : 0;
      if (score > bestScore && score >= 0.06) {
        bestScore = score;
        bestId = id;
      }
    }

    if (bestId !== null) {
      const track = this.tracks.get(bestId)!;
      usedTrackIds.add(bestId);
      const dt = Math.max(0.016, Math.min(1, (nowMs - track.lastSeenMs) / 1000));
      track.prevCentroidY = track.centroidY;
      const nextBox = smooth ? smoothBox(track.box, box, 0.58) : box;
      const nc = centroid(nextBox);
      track.vx = (nc.x - track.centroidX) / dt * 0.4 + track.vx * 0.6;
      track.vy = (nc.y - track.centroidY) / dt * 0.4 + track.vy * 0.6;
      track.centroidX = nc.x;
      track.centroidY = nc.y;
      track.box = nextBox;
      track.confidence = confidence;
      // Preserve higher-specificity category when local detector fluctuates
      track.category = category;
      track.lastSeenMs = nowMs;

      if (dualLine?.enabled) {
        // Dual counting lines: dedicated Entry line and Exit line crossed in either direction
        const crossedEntry =
          (track.prevCentroidY < lineY && track.centroidY >= lineY) ||
          (track.prevCentroidY > lineY && track.centroidY <= lineY);
        const crossedExit =
          (track.prevCentroidY < exitLineY && track.centroidY >= exitLineY) ||
          (track.prevCentroidY > exitLineY && track.centroidY <= exitLineY);

        if (!track.crossedEntryLine && crossedEntry) {
          track.crossedEntryLine = true;
          track.crossedLine = true;
          track.direction = 'entry';
          this.entryCount += 1;
        } else if (!track.crossedExitLine && crossedExit) {
          track.crossedExitLine = true;
          track.crossedLine = true;
          track.direction = 'exit';
          this.exitCount += 1;
        }
      } else {
        const movedDown = track.prevCentroidY < lineY && track.centroidY >= lineY;
        const movedUp = track.prevCentroidY > lineY && track.centroidY <= lineY;

        if (!track.crossedLine && (movedDown || movedUp)) {
          track.crossedLine = true;
          if (directionMode === 'top-to-bottom-entry') {
            track.direction = movedDown ? 'entry' : 'exit';
          } else {
            track.direction = movedUp ? 'entry' : 'exit';
          }
          if (track.direction === 'entry') this.entryCount += 1;
          else if (track.direction === 'exit') this.exitCount += 1;
        } else if (track.direction === 'unknown') {
          const dy = track.centroidY - track.prevCentroidY;
          if (Math.abs(dy) > 10) {
            if (directionMode === 'top-to-bottom-entry') {
              track.direction = dy > 0 ? 'entry' : 'exit';
            } else {
              track.direction = dy < 0 ? 'entry' : 'exit';
            }
          }
        }
      }

      return track;
    }

    const id = this.nextId++;
    const track: TrackState = {
      trackId: id,
      category,
      confidence,
      box,
      centroidX: c.x,
      centroidY: c.y,
      prevCentroidY: c.y,
      vx: 0,
      vy: 0,
      crossedLine: false,
      crossedEntryLine: false,
      crossedExitLine: false,
      direction: 'unknown',
      lastSeenMs: nowMs,
      plateRaw: '',
      plateNormalized: '',
      plateFormat: 'Unverified',
      stateCode: '',
      ocrConfidence: 0,
      validationStatus: 'rejected',
      readability: 'partial',
      plateBox: [0, 0, 0, 0],
      plateColorHint: 'unknown',
      ocrAttempts: 0,
      ocrInFlight: false,
      lastOcrAtMs: 0,
      plateVotes: new Map(),
      voteCount: 0,
    };
    this.tracks.set(id, track);
    usedTrackIds.add(id);
    return track;
  }

  /**
   * Updates tracks from high-FPS local in-browser detections while preserving attached OCR plates.
   */
  public updateLocal(
    detections: LocalVehicleBox[],
    entryLineRatio: number,
    directionMode: DirectionMode,
    nowMs: number,
    dualLine?: DualLineConfig,
    roiPolygon?: NormalizedPoint[],
  ): ActiveTrackOverlay[] {
    // Tighter expiry in real-time mode so boxes disappear promptly once vehicles leave frame
    for (const [id, tr] of this.tracks.entries()) {
      if (nowMs - tr.lastSeenMs > 900) {
        this.tracks.delete(id);
      }
    }

    const useRoi = Boolean(roiPolygon && roiPolygon.length >= 3);
    const usedTrackIds = new Set<number>();
    for (const det of detections) {
      if (useRoi && roiPolygon) {
        // Test bottom-center (ground contact point) and centroid against the ROI polygon
        const cx = (det.box[1] + det.box[3]) / 2000;
        const groundY = det.box[2] / 1000;
        const midY = (det.box[0] + det.box[2]) / 2000;
        if (!pointInPolygon(cx, groundY, roiPolygon) && !pointInPolygon(cx, midY, roiPolygon)) {
          continue;
        }
      }
      this.matchOrCreate(
        det.box,
        det.category,
        det.confidence,
        entryLineRatio,
        directionMode,
        nowMs,
        usedTrackIds,
        true,
        dualLine,
      );
    }

    // Keep briefly occluded tracks alive for up to 350ms so boxes don't flicker
    const visible: ActiveTrackOverlay[] = [];
    for (const tr of this.tracks.values()) {
      if (nowMs - tr.lastSeenMs <= 350) {
        visible.push(toOverlay(tr));
      }
    }
    return visible;
  }

  /**
   * Picks the best active track needing a cropped OCR plate read (largest / closest first).
   */
  public getOcrCandidate(nowMs: number, minRetryGapMs = 2600): ActiveTrackOverlay | null {
    let best: TrackState | null = null;
    let bestArea = 0;

    for (const tr of this.tracks.values()) {
      if (nowMs - tr.lastSeenMs > 300) continue;
      if (tr.ocrInFlight) continue;
      if (tr.validationStatus === 'verified') continue;
      if (tr.ocrAttempts >= 2) continue;
      if (tr.ocrAttempts > 0 && nowMs - tr.lastOcrAtMs < minRetryGapMs) continue;

      const w = tr.box[3] - tr.box[1];
      const h = tr.box[2] - tr.box[0];
      const area = w * h;
      // Skip tiny distant vehicles where plates cannot be read reliably
      if (w < 95 || h < 70 || area < 9000) continue;

      if (area > bestArea) {
        bestArea = area;
        best = tr;
      }
    }

    return best ? toOverlay(best) : null;
  }

  /**
   * Picks up to maxCount active tracks needing a plate read (largest / closest first)
   * with optional zone-focused filtering around the configured entry/exit line to avoid
   * wasting OCR quota on tiny distant vehicles.
   */
  public getOcrCandidates(
    nowMs: number,
    maxCount = 4,
    minRetryGapMs = 6000,
    zoneFilter?: { zoneOnly: boolean; entryLineRatio: number },
  ): ActiveTrackOverlay[] {
    const scored: Array<{ tr: TrackState; score: number }> = [];
    const lineY = (zoneFilter?.entryLineRatio ?? 0.62) * 1000;
    const bandMin = Math.max(120, lineY - 360);
    const bandMax = Math.min(960, lineY + 320);

    for (const tr of this.tracks.values()) {
      if (nowMs - tr.lastSeenMs > 400) continue;
      if (tr.ocrInFlight) continue;
      // Keep scanning until verified with at least 2 consensus votes (max 3 attempts)
      if (tr.validationStatus === 'verified' && tr.voteCount >= 2) continue;
      if (tr.ocrAttempts >= 3) continue;
      if (tr.ocrAttempts > 0 && nowMs - tr.lastOcrAtMs < minRetryGapMs) continue;

      const w = tr.box[3] - tr.box[1];
      const h = tr.box[2] - tr.box[0];
      const area = w * h;
      if (w < 90 || h < 65 || area < 8500) continue;

      if (zoneFilter?.zoneOnly) {
        if (tr.centroidY < bandMin || tr.centroidY > bandMax) continue;
      }

      // Prioritize vehicles close to the zone line and large enough to read cleanly
      const distPenalty = Math.abs(tr.centroidY - lineY) / 1000;
      const score = area * (1.25 - Math.min(0.6, distPenalty * 0.6)) * (tr.voteCount === 1 ? 0.85 : 1);
      scored.push({ tr, score });
    }

    scored.sort((a, b) => b.score - a.score);
    return scored.slice(0, maxCount).map((entry) => toOverlay(entry.tr));
  }

  public markOcrInFlight(trackId: number, inFlight: boolean, nowMs = Date.now()) {
    const tr = this.tracks.get(trackId);
    if (!tr) return;
    tr.ocrInFlight = inFlight;
    if (inFlight) {
      tr.ocrAttempts += 1;
      tr.lastOcrAtMs = nowMs;
    }
  }

  public attachPlateResult(
    trackId: number,
    plate: AnalyzedPlate,
    ocrThreshold: number,
  ): ActiveTrackOverlay | null {
    const tr = this.tracks.get(trackId);
    if (!tr) return null;

    const validated = validateIndianPlate(
      plate.rawText,
      plate.ocrConfidence,
      ocrThreshold,
      plate.plateColorHint,
    );

    const candidateKey = validated.normalizedPlate;
    if (candidateKey) {
      const prevVote = tr.plateVotes.get(candidateKey) || { count: 0, totalConf: 0 };
      prevVote.count += 1;
      prevVote.totalConf += Math.max(0.05, plate.ocrConfidence);
      tr.plateVotes.set(candidateKey, prevVote);

      // Compute winning consensus plate across frames for this track ID
      let winningPlate = candidateKey;
      let winningVotes = prevVote.count;
      let winningScore = prevVote.count * 1.15 + prevVote.totalConf / prevVote.count;

      for (const [k, v] of tr.plateVotes.entries()) {
        const s = v.count * 1.15 + v.totalConf / v.count;
        if (s > winningScore) {
          winningScore = s;
          winningPlate = k;
          winningVotes = v.count;
        }
      }

      if (winningPlate === candidateKey) {
        tr.plateRaw = plate.rawText;
        tr.plateNormalized = validated.normalizedPlate;
        tr.plateFormat = validated.plateFormat;
        tr.stateCode = validated.stateCode;
        tr.ocrConfidence = Math.max(tr.ocrConfidence, plate.ocrConfidence);
        tr.validationStatus =
          winningVotes >= 2 && validated.validationStatus === 'review' && plate.ocrConfidence >= ocrThreshold - 0.1
            ? 'verified'
            : validated.validationStatus;
        tr.readability = plate.readability;
        tr.plateColorHint = plate.plateColorHint;
      }
      tr.voteCount = winningVotes;
    } else if (!tr.plateNormalized) {
      tr.readability = plate.readability;
      tr.ocrConfidence = Math.max(tr.ocrConfidence, plate.ocrConfidence);
    }

    // Convert vehicle-crop-relative plate box into full-frame normalized coordinates
    const [py1, px1, py2, px2] = plate.box;
    if (py2 > py1 && px2 > px1) {
      const vw = tr.box[3] - tr.box[1];
      const vh = tr.box[2] - tr.box[0];
      tr.plateBox = [
        tr.box[0] + (py1 / 1000) * vh,
        tr.box[1] + (px1 / 1000) * vw,
        tr.box[0] + (py2 / 1000) * vh,
        tr.box[1] + (px2 / 1000) * vw,
      ];
    }

    return toOverlay(tr);
  }

  public setSavedDetectionId(trackId: number, detectionId: string) {
    const tr = this.tracks.get(trackId);
    if (tr) tr.savedDetectionId = detectionId;
  }

  /**
   * Full-frame update for manual server-side scans (images & Detailed mode).
   */
  public update(
    detections: AnalyzedVehicle[],
    entryLineRatio: number,
    directionMode: DirectionMode,
    ocrThreshold: number,
    nowMs: number,
    dualLine?: DualLineConfig,
    roiPolygon?: NormalizedPoint[],
  ): ActiveTrackOverlay[] {
    for (const [id, tr] of this.tracks.entries()) {
      if (nowMs - tr.lastSeenMs > 15_000) {
        this.tracks.delete(id);
      }
    }

    const useRoi = Boolean(roiPolygon && roiPolygon.length >= 3);
    const usedTrackIds = new Set<number>();
    const results: ActiveTrackOverlay[] = [];

    for (const det of detections) {
      if (useRoi && roiPolygon) {
        const cx = (det.box[1] + det.box[3]) / 2000;
        const groundY = det.box[2] / 1000;
        const midY = (det.box[0] + det.box[2]) / 2000;
        if (!pointInPolygon(cx, groundY, roiPolygon) && !pointInPolygon(cx, midY, roiPolygon)) {
          continue;
        }
      }
      const track = this.matchOrCreate(
        det.box,
        det.category,
        det.confidence,
        entryLineRatio,
        directionMode,
        nowMs,
        usedTrackIds,
        false,
        dualLine,
      );

      const validated = validateIndianPlate(
        det.plate.rawText,
        det.plate.ocrConfidence,
        ocrThreshold,
        det.plate.plateColorHint,
      );

      track.plateRaw = det.plate.rawText;
      track.plateNormalized = validated.normalizedPlate;
      track.plateFormat = validated.plateFormat;
      track.stateCode = validated.stateCode;
      track.ocrConfidence = det.plate.ocrConfidence;
      track.validationStatus = validated.validationStatus;
      track.readability = det.plate.readability;
      track.plateBox = det.plate.box;
      track.plateColorHint = det.plate.plateColorHint;

      results.push(toOverlay(track));
    }

    return results;
  }
}
