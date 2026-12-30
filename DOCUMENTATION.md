# VahanSight ANPR — Project Documentation

**VahanSight ANPR** is a full-stack, real-time Traffic Monitoring and Automatic License Plate Recognition (ANPR) command center tailored specifically to Indian license plate formats. It combines zero-latency in-browser vehicle detection and tracking with rate-paced server-side Gemini Vision OCR, cloud persistence in Firebase Firestore, local browser crop caching, real-time watchlist alerting, interactive spatial ROI/counting zones, traffic analytics with congestion heatmaps, and an integrated Python edge-deployment blueprint.

---

## 1. Key Capabilities

- **Real-Time Hybrid Vehicle Tracking**: Runs TensorFlow.js COCO-SSD (`lite_mobilenet_v2`) directly in the browser on WebGL (with automatic CPU fallback) for smooth video-rate vehicle detection, bounding boxes, and Track ID assignment.
- **Indian License Plate OCR & Validation**: Batches up to **4** tracked vehicle crops into a single server-side Gemini Vision request (`gemini-3.5-flash-lite`), applies position-aware OCR homoglyph normalization, validates against Indian RTO/HSRP patterns (all 28 States + 8 Union Territories, BH Series, EV Green, Commercial Yellow, Temporary, Diplomatic, and Defence plates), and uses multi-frame consensus voting across Track IDs.
- **Spatial Zones (Polygon ROI & Dual Counting Lines)**: Draw and drag an interactive Polygon Region of Interest (ROI) mask (auto-dimming exterior lanes) and toggle between a single directional line or independent **Entry** and **Exit** counting lines. Configurations persist per camera profile and export directly to `edge_config.json`.
- **Watchlist & Instant Alerting**: Maintain `blacklist`, `watch`, and `vip` plate lists with real-time visual alert banners, crimson/amber/emerald canvas box highlights, optional Web Audio alert chimes, timeline alert markers, and immutable audit trail logging.
- **Smarter Video UX**: Supports video uploads up to **500 MB** (MP4, WebM, MOV, M4V, OGV/OGG) and images up to **12 MB** (JPG, PNG, WebP, BMP), live webcam capture, frame-by-frame stepping (`<` / `>`), clickable detection/alert markers on the scrubber timeline, drag-and-drop loading, and automatic OCR skipping while scrubbing or fast-forwarding above `1.5x`.
- **Traffic Analytics & Congestion Heatmap**: Filter by camera, vehicle category, and date range (**All**, **Today**, **7D**, **30D**, **Custom**). Visualize Hourly Entry/Exit flow, Vehicle Category Mix, Daily Traffic Volume, Day-of-Week distribution, Repeat Plate rate, Camera-Wise tables, and a **7×24 Day × Hour Traffic Congestion Heatmap**.
- **Privacy-First Hybrid Storage & Evaluation**: Structured telemetry is stored per authenticated user in Firestore; vehicle/plate image crops are stored strictly locally in browser IndexedDB (`vahansight_crops_db`) with configurable retention cleanup. Precision, Recall, F1, Exact-Match OCR accuracy, and latency are calculated purely from operator-recorded ground-truth samples.
- **Exports & Edge Readiness**: One-click exports for `edge_config.json` (thresholds, cameras, zones, ROI polygons, watchlist), full JSON backups, CSV analytics reports, printable PDF reports, and native-resolution annotated PNG snapshots from Live Monitoring.

---

## 2. System Architecture

```text
┌─────────────────────────────────────────────────────────────────────────┐
│                          Browser (React 19 + Vite)                      │
│                                                                         │
│  Video / Webcam / Image                                                 │
│          │                                                              │
│          ├──► TF.js COCO-SSD (WebGL / CPU) ──► VehicleTracker (IoU +   │
│          │    lite_mobilenet_v2                 velocity prediction,    │
│          │                                      Polygon ROI, Dual Line) │
│          │                                             │                │
│          ├──► Canvas Overlay (boxes, ROI scrim,        ├──► Zone OCR    │
│          │    Entry/Exit lines, watchlist colors)      │    candidate   │
│          │                                             │    selector    │
│          ├──► Local Crop Cache (IndexedDB)             │                │
│          │    vahansight_crops_db                      ▼                │
│          ├──► Zone Configs (localStorage)    Low-Light Crop Enhancer    │
│          │    per-camera ROI & lines         (gamma + contrast stretch) │
│          └──► Firebase Client SDK                      │                │
│               (Auth + Firestore live listeners)        │ JPEG crops     │
└────────────────────────────────────────────────────────┼────────────────┘
                                                         ▼ (HTTPS JSON)
┌─────────────────────────────────────────────────────────────────────────┐
│                  Express Backend Server (server.ts, Port 3000)          │
│                                                                         │
│  • Serves Vite middleware (dev) or built dist/ SPA (production)         │
│  • Zod payload validation & server-side OCR rate pacing (>= 4.2s gap)   │
│  • Cached @google/genai client (keeps GEMINI_API_KEY strictly server)   │
│  • Routes: /api/health, /api/anpr/analyze, /api/anpr/read-plate(s)      │
└────────────────────────────────────────────────────────┬────────────────┘
                                                         ▼
┌─────────────────────────────────────────────────────────────────────────┐
│                   Gemini Vision Interactions API                        │
│        gemini-3.5-flash-lite (fast/OCR) · gemini-helium (detailed)      │
│          Structured JSON output · thinking_level: 'minimal'             │
└─────────────────────────────────────────────────────────────────────────┘

┌─────────────────────────────────────────────────────────────────────────┐
│                        Firebase (User-Scoped)                           │
│   Google Sign-In Auth + Owner-Isolated Firestore Collections (/users/*) │
└─────────────────────────────────────────────────────────────────────────┘
```

---

## 3. Tech Stack

| Layer | Technologies |
|---|---|
| **Frontend** | React `19.0.1`, TypeScript `7.0.2`, Vite `8.3.0`, Tailwind CSS `4.3.3` (`@tailwindcss/vite`), Lucide React `0.546.0`, Recharts `3.11.3` |
| **In-Browser CV** | TensorFlow.js (`@tensorflow/tfjs` `4.22.0`), COCO-SSD (`@tensorflow-models/coco-ssd` `2.2.3`) |
| **Backend** | Node.js, Express `4.21.2`, `tsx` `4.21.0`, Zod `4.6.7`, `dotenv` `17.2.3` |
| **AI / Vision OCR** | Google GenAI SDK (`@google/genai` `2.4.0`) — Interactions API (`gemini-3.5-flash-lite`, `gemini-helium`) |
| **Auth & Cloud DB** | Firebase `13.5.1` (Google Auth + Cloud Firestore) |
| **Local Storage** | IndexedDB (`vahansight_crops_db`) for image crops; `localStorage` for per-camera ROI/dual-line configs |
| **Design Tokens** | Dark slate command-center UI (`#0B0F14` base, `#11161D` surface, `#242E3A` borders, `#F59E0B` amber primary, `#38BDF8` sky info, `#22C55E` emerald verified, `#EF4444` red alert), tabular numerals |

---

## 4. Project Structure

```text
/
├── server.ts                       # Express server, Gemini Vision proxy routes, pacing guard, Vite/static hosting
├── index.html                      # SPA entry point
├── metadata.json                   # App name, description, camera permission, server Gemini capability
├── package.json                    # Scripts and dependencies
├── vite.config.ts                  # Vite configuration
├── tsconfig.json                   # TypeScript configuration
├── firebase-blueprint.json         # Formal Firestore entity schemas & collection paths
├── firestore.rules                 # Owner-isolated Firestore Security Rules
├── firebase-applet-config.json     # Firebase project/database binding
├── .env.example                    # Required environment variable template
└── src/
    ├── main.tsx                    # React root mount
    ├── index.css                   # Tailwind CSS import & global typography/print styles
    ├── App.tsx                     # Auth gate, navigation shell, bounded Firestore listeners, toast state
    ├── types/
    │   └── anpr.ts                 # Shared TypeScript interfaces & enums
    ├── components/
    │   ├── AuthGate.tsx            # Google Sign-In screen
    │   ├── ErrorBoundary.tsx       # Runtime React error boundary
    │   └── PlateBadge.tsx          # Formatted Indian plate display & status indicator components
    ├── lib/
    │   ├── realtimeDetector.ts     # Lazy TF.js COCO-SSD loader & normalized box extractor
    │   ├── tracker.ts              # ByteTrack-inspired IoU + velocity tracker, consensus voting, ROI & dual-line logic
    │   ├── geometry.ts             # Ray-casting pointInPolygon() & per-camera ZoneConfig localStorage helpers
    │   ├── imagePreprocess.ts      # Normalized canvas cropping, CV kernels (denoise/grayscale/adaptive/sharpen), low-light enhancement
    │   ├── indianPlate.ts          # Indian RTO codes, HSRP/BH/EV/Yellow/Temp/Diplomatic/Defence validation & normalization
    │   ├── alerts.ts               # Web Audio watchlist chime generator & dwell duration formatter
    │   ├── indexedDb.ts            # Local browser IndexedDB crop cache CRUD & retention purge
    │   ├── firebase.ts             # Firebase SDK init & structured error handler
    │   ├── firestoreRepo.ts        # Atomic detection writes, vehicles/cameras/watchlist/settings/audit CRUD
    │   └── exportUtils.ts          # CSV export, generic file download, timestamp helpers, PDF print trigger
    └── views/
        ├── OverviewView.tsx        # KPI summary dashboard & quick upload/navigation entry
        ├── LiveMonitorView.tsx     # Real-time tracking, batched OCR, ROI/dual-line editor, alerts, playback bar, snapshot export
        ├── VehicleDetectionView.tsx# Detected vehicle gallery & category filter view
        ├── PlateRecognitionView.tsx# Plate crop preprocessing inspector & manual operator correction editor
        ├── VehicleHistoryView.tsx  # Two-tab registry: Vehicle History (dwell/repeat tracking) & Watchlist/Alerts management
        ├── AnalyticsView.tsx       # Date/camera/category filters, Day×Hour congestion heatmap, Recharts flows, CSV/PDF export
        ├── CameraManagementView.tsx# Camera profile directory (webcam, video, redacted RTSP metadata)
        ├── DetectionLogsView.tsx   # Chronological detection log table & immutable audit trail
        ├── SettingsView.tsx        # Thresholds, retention purge, edge_config.json / JSON backup exports, ground-truth eval metrics
        └── PythonBlueprintView.tsx # Production Python YOLOv8 + FastAPI edge architecture reference
```

---

## 5. Application Modules

| Navigation Section | View File | Purpose |
|---|---|---|
| **Dashboard Overview** | `OverviewView.tsx` | High-level KPI counts, recent detections, and quick entry to upload or live monitoring. |
| **Live Monitoring** | `LiveMonitorView.tsx` | Upload video (up to 500 MB) / image (up to 12 MB) or start webcam; live TF.js tracking, rate-paced batched OCR, Zone OCR, Low-Light Lift, Polygon ROI editor, Dual Counting Line, frame stepping, timeline markers, watchlist alert banner & chime, ground-truth sample logger, and annotated PNG snapshot export. |
| **Vehicle Detection** | `VehicleDetectionView.tsx` | Browse detected vehicles with confidence scores, categories, local crop thumbnails, and inspection links. |
| **License Plates** | `PlateRecognitionView.tsx` | Deep plate inspection with client-side preprocessing modes (`original`, `denoise`, `grayscale`, `adaptive`, `sharpened`), validation notes, and manual operator plate correction (logged to Audit Trail). |
| **Vehicle History** | `VehicleHistoryView.tsx` | **Registry tab**: aggregated per-plate visit counts, average dwell time, repeat-visitor highlighting (`>= 3` visits), timeline drawer (`Inside` / `Exited`), and 1-click Flag button. **Watchlist & Alerts tab**: create/mute/delete `blacklist`, `watch`, and `vip` rules. |
| **Traffic Analytics** | `AnalyticsView.tsx` | Filter by camera, vehicle category, and date range (`All`, `Today`, `7D`, `30D`, `Custom`). Includes **Day × Hour Traffic Congestion Heatmap**, Hourly Entry/Exit chart, Category Mix, Daily Volume, Day-of-Week strip, repeat-plate rate, net inside balance, Camera-Wise table, CSV export, and printable PDF view. |
| **Camera Management** | `CameraManagementView.tsx` | Add/update/remove camera profiles (`webcam`, `video`, `rtsp`). RTSP credentials are never stored in browser or Firestore (`hasCredentials` flag only). |
| **Detection Logs** | `DetectionLogsView.tsx` | Searchable chronological record log plus append-only operational Audit Trail (`detection_saved`, `plate_edited`, `watchlist_alert`, `retention_purge`, etc.). |
| **System Settings** | `SettingsView.tsx` | Configure detection threshold, OCR threshold, duplicate cooldown, frame-skip interval, processing width, default preprocessing stage, retention window, retention cleanup runner, `edge_config.json` & full JSON backup exports, and live Ground-Truth Evaluation Metrics (Precision, Recall, F1, Exact Match, est. FPS/latency). |
| **Python Blueprint** | `PythonBlueprintView.tsx` | Integrated reference architecture for deploying the pipeline on edge hardware using YOLOv8 + FastAPI + RTSP streams. |

---

## 6. Hybrid Detection, Tracking & OCR Pipeline

1. **In-Browser Real-Time Detection (`src/lib/realtimeDetector.ts`)**
   - Lazily loads `@tensorflow-models/coco-ssd` (`lite_mobilenet_v2`) on WebGL (falling back to CPU if unavailable).
   - Maps COCO classes `car`, `motorcycle`, `bus`, `truck` to normalized `[ymin, xmin, ymax, xmax]` boxes in `0..1000`.
   - Manual `Scan Frame` requests also detect `Auto-Rickshaw` and `Other` via Gemini Vision.

2. **ByteTrack-Inspired Tracker (`src/lib/tracker.ts`)**
   - Associates boxes across frames using IoU + velocity-predicted centroids with exponential box smoothing (`alpha = 0.58`).
   - Retains occluded tracks briefly (`350ms` in live mode) to eliminate flicker and expires stale tracks promptly (`900ms`).
   - **Polygon ROI Masking**: When enabled, vehicles whose ground-contact point `(centerX, bottomY)` and centroid fall outside the user-drawn polygon are excluded from tracking, counting, and OCR.
   - **Counting Lines**:
     - *Single-Line Mode*: Uses vertical crossing direction (`top-to-bottom-entry` or `bottom-to-top-entry`) to increment Entry or Exit counters.
     - *Dual-Line Mode*: Independent `Entry Line` (`#22C55E`) and `Exit Line` (`#38BDF8`) crossed in either direction.

3. **Smarter Plate OCR & Rate Pacing**
   - **Zone OCR Band**: Restricts automatic OCR candidates to vehicles near the Entry/Exit line (`[max(120, lineY - 360), min(960, lineY + 320)]` in `0..1000` coords) so quota isn't wasted on tiny distant vehicles.
   - **Low-Light Crop Enhancement (`enhanceCropForOcr`)**: Samples crop luminance and dynamic range; leaves bright daylight crops untouched (preserving EV green / yellow / white color cues) and applies gamma lift + contrast stretch only on dark or low-contrast crops (`avgLum < 92` or `range < 135`).
   - **Batched API Calls**: Sends up to **4** vehicle crops in a single `POST /api/anpr/read-plates` request, spaced by `>= 4.5s` on the client and enforced by a `4200ms` minimum gap guard on the server (`~13 RPM max`, keeping Free Tier 15 RPM limits happy).
   - **Multi-Frame Consensus Voting**: Tracks OCR votes per Track ID (up to 3 attempts). Promotes `'review'` plates to `'verified'` when the winning consensus plate reaches `>= 2` votes with confidence `>= ocrThreshold - 0.1`.
   - **Playback-Aware Skipping**: Automatically pauses live OCR while dragging the video seek slider or playing faster than `1.5x`.
   - **429 Recovery**: On HTTP `429`, parses `Retry-After` / message cooldown and displays a live countdown banner while keeping local video tracking running seamlessly.

---

## 7. Indian License Plate Validation (`src/lib/indianPlate.ts`)

All recognized plate text passes through deterministic cleaning, position-aware homoglyph normalization (`O/Q/D→0`, `I/L→1`, `Z→2`, `S→5`, `B→8` in digit slots; `0→O`, `1→I`, `2→Z`, `5→S`, `8→B` in letter slots), and regex verification:

| Format | Pattern / Rule | Notes |
|---|---|---|
| **Standard State** | `^[A-Z]{2}[0-9]{1,2}[A-Z]{0,3}[0-9]{4}$` | Validated against all 28 States, 8 Union Territories, plus legacy prefixes (`OR`, `UA`, `TS`, `TG`). |
| **Commercial Yellow** | Standard State + `plateColorHint === 'yellow'` | Tagged as `Commercial Yellow`. |
| **EV Green** | Standard State + `plateColorHint === 'green'` | Tagged as `EV Green`. |
| **BH Series** | `^[0-9]{2}BH[0-9]{4}[A-Z]{2}$` | All-India Bharat Series (e.g., `22BH1234AA`). |
| **Temporary** | `^T[0-9]{4}[A-Z]{2}[0-9]{4}[A-Z]{0,2}$` or red plate | Tagged as `Temporary`. |
| **Diplomatic / Consular** | `^[0-9]{1,3}(CD|CC|UN)[0-9]{1,4}$` or blue plate | State code `DIP`. |
| **Defence** | `^[0-9]{2}[A-Z][0-9]{6}[A-Z]$` | Indian Armed Forces format (`DEF`). |
| **Legacy / Special** | Alphanumeric 6–12 chars fallback | Retained for operator review instead of silently discarded. |

**Validation Tiers**:
- `verified`: Matched a known pattern, length `>= 8`, and adjusted confidence `>= ocrThreshold`.
- `review`: Recognized format/fallback, or below `ocrThreshold` but above `max(0.25, ocrThreshold - 0.2)`.
- `rejected`: Too short, unreadable, or below review threshold.

---

## 8. Backend API Reference (`server.ts`)

Base URL: same origin (default port `3000`). Maximum JSON body size: `12 MB`.

### `GET /api/health`
Returns server liveness and whether `GEMINI_API_KEY` is configured.
```json
{ "ok": true, "visionConfigured": true }
```

### `POST /api/anpr/analyze`
Full-frame vehicle detection + license plate OCR (used for images, manual `Scan Frame`, and non-live Auto-Scan).
- **Body**:
  - `imageBase64` *(string, required, max 10 MB)*: JPEG/PNG/WebP data URL or raw base64.
  - `mimeType` *(`image/jpeg` | `image/png` | `image/webp`, default `image/jpeg`)*.
  - `detectionThreshold` *(number `0.1–0.99`, default `0.4`)*.
  - `ocrThreshold` *(number `0.1–0.99`, default `0.4`)*.
  - `fastMode` *(boolean, default `true`)* — `true` uses `gemini-3.5-flash-lite`; `false` uses `gemini-helium`.
- **Response (`200`)**: `{ vehicles: AnalyzedVehicle[], lightingCondition: string, processingMs: number }`

### `POST /api/anpr/read-plates` *(Batched — Primary Live Mode Endpoint)*
Reads plates from **1–4** cropped vehicle images in a single Gemini Vision call.
- **Body**: `{ crops: Array<{ trackId: number, imageBase64: string, mimeType?: string }> }` (max 4 crops, 2.5 MB each).
- **Response (`200`)**: `{ results: Array<{ trackId: number, plate: AnalyzedPlate }>, processingMs: number }`
- **Rate Limiting (`429`)**: Returns `{ error, retryAfterSec }` with `Retry-After` header if within `4200ms` pacing gap or upstream cooldown.

### `POST /api/anpr/read-plate`
Single-crop plate reader endpoint (same pacing and response sanitization rules as batch endpoint).
- **Body**: `{ imageBase64: string, mimeType?: string }` (max 3 MB).
- **Response (`200`)**: `{ plate: AnalyzedPlate, processingMs: number }`

---

## 9. Data Model & Persistence

### Cloud Firestore Collections (Owner-Isolated under `/users/{userId}/...`)
All collections enforce `isOwner(userId)` rules in `firestore.rules` and server timestamps:

| Path | Entity | Purpose |
|---|---|---|
| `/users/{userId}/private/{profileId}` | `OperatorProfile` | Operator display name, email, role (`operator`). |
| `/users/{userId}/cameras/{cameraId}` | `Camera` | Camera metadata, source type (`webcam`/`video`/`rtsp`), redacted RTSP status, line defaults. |
| `/users/{userId}/vehicles/{vehicleKey}` | `Vehicle` | Aggregated unique vehicle registry keyed by normalized plate (`VEH_<PLATE>`) or track fallback. Tracks `visitCount`, `bestConfidence`, `firstSeenAt`, `lastSeenAt`. |
| `/users/{userId}/detections/{detectionId}` | `DetectionRecord` | Chronological detection events with box coords, category, direction, OCR metrics, and `hasLocalCrop` flag (no image blobs stored in Firestore). |
| `/users/{userId}/watchlist/{entryId}` | `WatchlistEntry` | Flagged plates (`blacklist`, `watch`, `vip`) with label, reason, and `alertEnabled` toggle. |
| `/users/{userId}/auditLogs/{logId}` | `AuditLog` | Append-only audit events (`detection_saved`, `plate_edited`, `camera_*`, `watchlist_*`, `retention_purge`, `settings_updated`, `evaluation_logged`). |
| `/users/{userId}/settings/{settingsId}` | `SystemSettings` | Operator detection/OCR thresholds, cooldown, resolution width, preprocessing mode, retention days. |
| `/users/{userId}/evalCases/{caseId}` | `EvalCase` | Ground-truth accuracy evaluation records entered in Live Monitor. |

### Browser-Local Storage
- **IndexedDB (`vahansight_crops_db` / store `crops`)**: Stores `{ detectionId, vehicleDataUrl, plateDataUrl, savedAtMs }` indexed by `savedAtMs` so retention cleanup purges both Firestore docs and local crops simultaneously.
- **`localStorage` (`vahansight_zone_v1_<cameraId>`)**: Persists per-camera `entryLineY`, `exitLineY`, `dualLineEnabled`, `directionMode`, `roiPolygon`, and `roiEnabled`.

---

## 10. Security & Privacy

- **Secret Isolation**: `GEMINI_API_KEY` is loaded exclusively in `server.ts` from server environment variables (`process.env.GEMINI_API_KEY`) and is never sent to the browser or rendered in UI forms.
- **No Raw Image Uploads to Cloud DB**: Only structured metadata and bounding box coordinates are written to Firestore; cropped images stay inside the operator's browser IndexedDB.
- **Owner-Isolated Access**: `firestore.rules` restricts read, list, write, and delete operations on every subcollection strictly to the signed-in owner UID matching `request.auth.uid == userId`.
- **RTSP Credential Protection**: Browser camera records never persist RTSP passwords or URLs containing secrets (`hasCredentials` boolean only).
- **Input Validation**: All API request bodies are validated with Zod; all model outputs are clamped, box-sorted, enum-filtered, and length-capped before returning to the client.
- **No Synthetic Benchmarks or Telemetry**: Ground-truth evaluation metrics reflect only real operator-submitted samples.

---

## 11. Exports & Edge Deployment (`edge_config.json`)

From **System Settings → Edge Deployment & Backup Exports**, you can download:
- **`edge_config.json`**: Syncs your live thresholds, camera list, per-camera `entryLineY`, `exitLineY`, `dualLineEnabled`, `directionMode`, `roiEnabled`, `roiPolygon`, and `watchlist` entries for ingestion by the Python YOLOv8 + FastAPI edge pipeline documented in the **Python Blueprint** view.
- **Full Backup (JSON)**: Exports settings, cameras, watchlist, vehicles, and detections.
- **Analytics CSV & Printable PDF**: Generated directly from the currently filtered dataset inside **Traffic Analytics**.
- **Annotated Snapshot PNG**: Captured at native video/image resolution with boxes, zone lines, ROI mask, and plate labels directly from **Live Monitoring**.

---

## 12. Environment Variables, Commands & Deployment

### Environment Variables (`.env.example`)
| Variable | Required | Description |
|---|---|---|
| `GEMINI_API_KEY` | Yes (for OCR / Scan Frame) | Server-side API key used by `@google/genai` in `server.ts`. |
| `APP_URL` | Optional / Runtime | Public service URL injected by the hosting environment. |
| `PORT` | Optional (default `3000`) | HTTP listen port for Express. |

### NPM Scripts (`package.json`)
| Command | Action |
|---|---|
| `npm run dev` | Starts the Express + Vite middleware dev server via `tsx server.ts` on port `3000`. |
| `npm run build` | Builds the production React bundle into `dist/`. |
| `npm run start` | Runs `node server.ts` serving the API routes and built `dist/` SPA. |
| `npm run lint` | Runs strict TypeScript validation (`tsc --noEmit`). |
| `npm run clean` | Removes `dist` and `server.js`. |

---

## 13. Known Constraints & Troubleshooting

- **Video codec playback errors**: Some `.mov` or H.265/HEVC `.mp4` files cannot be decoded natively by all browsers. Re-encode to H.264 `.mp4` or `.webm` if the player reports a decode error.
- **Free Tier OCR rate limits (`429`)**: Gemini Free Tier allows ~15 RPM. The app automatically batches up to 4 vehicles per request, paces requests at `>= 4.2s`, skips OCR while scrubbing or playing at `2x`, and recovers automatically after the cooldown countdown while live vehicle tracking continues uninterrupted.
- **Camera access permissions**: Live webcam mode requires browser camera permission over HTTPS (or `localhost`).
- **Firestore crop visibility across devices**: Because vehicle/plate crops are stored privately in IndexedDB per browser, detection metadata syncs across devices while image thumbnails appear only on the browser that captured them.
- **Firestore listener bounds**: Live listeners are bounded (`50` cameras, `200` vehicles, `250` detections, `120` audit logs, `100` eval cases, `200` watchlist entries) to preserve quota and UI responsiveness.
