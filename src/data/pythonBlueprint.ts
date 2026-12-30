export interface BlueprintModuleFile {
  id: string;
  path: string;
  title: string;
  category: 'Core' | 'Vision' | 'Recognition' | 'Database' | 'API & UI' | 'Setup';
  description: string;
  code: string;
}

export interface ModelSpecRow {
  stage: string;
  model: string;
  trainingStatus: string;
  weightsPath: string;
  datasetSource: string;
  hardwareNotes: string;
}

export interface DatasetSpecRow {
  name: string;
  task: string;
  scale: string;
  splitPolicy: string;
  source: string;
}

export interface RoadmapPhase {
  phase: number;
  title: string;
  duration: string;
  deliverables: string;
}

export const MODEL_SELECTION_MATRIX: ModelSpecRow[] = [
  {
    stage: 'Vehicle Detection',
    model: 'YOLOv8m / YOLO11m (or YOLOv8n on CPU)',
    trainingStatus: 'Pretrained COCO + fine-tune auto-rickshaw class',
    weightsPath: 'weights/vehicles_yolo11m.pt',
    datasetSource: 'COCO (car, motorcycle, bus, truck) + IDD Auto-Rickshaw',
    hardwareNotes: 'CPU: 6-14 FPS (nano @ 640px) · NVIDIA T4/RTX: 45-120 FPS',
  },
  {
    stage: 'Multi-Object Tracking',
    model: 'ByteTrack (Ultralytics tracker)',
    trainingStatus: 'Algorithmic (no training required)',
    weightsPath: 'Built-in bytetrack.yaml',
    datasetSource: 'N/A',
    hardwareNotes: 'Minimal CPU overhead; handles brief occlusion reliably',
  },
  {
    stage: 'License Plate Detection',
    model: 'Custom Fine-Tuned YOLOv8n / YOLOv8s',
    trainingStatus: 'Custom fine-tuning required',
    weightsPath: 'weights/indian_plate_yolov8s.pt',
    datasetSource: 'DataCluster Labs Indian Plates + Roboflow Universe',
    hardwareNotes: 'Single class: license_plate; train imgsz=640, epochs=60-100',
  },
  {
    stage: 'Primary OCR Engine',
    model: 'EasyOCR (en) / optional PaddleOCR',
    trainingStatus: 'Pretrained (optional CRNN fine-tune for stylized fonts)',
    weightsPath: '~/.EasyOCR/model/',
    datasetSource: 'Verified Indian HSRP + synthetic distorted plates',
    hardwareNotes: 'Combine multi-frame majority vote across persistent Track ID',
  },
  {
    stage: 'Fallback OCR Engine',
    model: 'Tesseract 5 (--oem 3 --psm 7)',
    trainingStatus: 'Pretrained English LSTM',
    weightsPath: 'System tessdata/eng.traineddata',
    datasetSource: 'N/A',
    hardwareNotes: 'Invoke only when EasyOCR confidence < 0.55 on clean crops',
  },
];

export const DATASET_GUIDE: DatasetSpecRow[] = [
  {
    name: 'Indian Number Plates (DataCluster Labs)',
    task: 'License Plate Detection & OCR',
    scale: '15,000+ HD urban & rural images',
    splitPolicy: '70% train / 20% val / 10% test grouped by camera scene',
    source: 'Kaggle (datacluster/indian-number-plates)',
  },
  {
    name: 'Roboflow Universe Indian Plate (YOLOv8)',
    task: 'Bounding-box plate detector fine-tuning',
    scale: '3,000–8,000 pre-annotated images',
    splitPolicy: 'Export PyTorch YOLOv8 data.yaml; deduplicate near-identical frames',
    source: 'universe.roboflow.com (Indian Number Plate)',
  },
  {
    name: 'Indian Driving Dataset (IDD)',
    task: 'Auto-rickshaw, two-wheeler, bus & dense mixed traffic',
    scale: '10,000+ road frames',
    splitPolicy: 'Stratify daylight / dusk / night frames across splits',
    source: 'idd.insaan.iiit.ac.in',
  },
  {
    name: 'Internal Site Calibration Set',
    task: 'Final evaluation & threshold tuning',
    scale: '300–500 manually labeled plates per CCTV angle',
    splitPolicy: 'Strictly held-out test set (never used for training)',
    source: 'Authorized site camera footage with ground-truth CSV',
  },
];

export const ROADMAP_PHASES: RoadmapPhase[] = [
  { phase: 1, title: 'Environment & Dependencies', duration: 'Day 1', deliverables: 'Python 3.11 venv, PyTorch (CPU/CUDA), Ultralytics, OpenCV, EasyOCR, Tesseract binary, SQLAlchemy, FastAPI, Streamlit.' },
  { phase: 2, title: 'Vehicle Detection', duration: 'Days 2–3', deliverables: 'YOLOv8/YOLO11 multi-vehicle pipeline, category counts, FPS benchmarking, auto-rickshaw class fine-tuning if needed.' },
  { phase: 3, title: 'License Plate Detection', duration: 'Days 4–6', deliverables: 'Roboflow/DataCluster dataset prep, YOLOv8s plate detector training, mAP@0.5 validation, weights exported to weights/.' },
  { phase: 4, title: 'Preprocessing & OCR', duration: 'Days 7–8', deliverables: 'Deskew, bilateral denoise, CLAHE grayscale, adaptive threshold, sharpen, EasyOCR + Tesseract fallback, Indian validator.' },
  { phase: 5, title: 'Tracking & Zones', duration: 'Days 9–10', deliverables: 'ByteTrack persistent IDs, virtual entry/exit line intersection counting, duplicate cooldown window per plate + camera.' },
  { phase: 6, title: 'Database Layer', duration: 'Days 11–12', deliverables: 'SQLAlchemy models for Vehicles, DetectionRecords, Cameras, AuditLogs; SQLite dev -> PostgreSQL prod migration config.' },
  { phase: 7, title: 'Dashboard & REST API', duration: 'Days 13–16', deliverables: 'FastAPI endpoints with JWT auth, redacted RTSP credentials, Streamlit live monitor, search & camera CRUD screens.' },
  { phase: 8, title: 'Traffic Analytics & Reports', duration: 'Days 17–18', deliverables: 'Hourly/daily density charts, peak hours, camera-wise breakdown, CSV and ReportLab PDF exports.' },
  { phase: 9, title: 'Testing & Evaluation', duration: 'Days 19–21', deliverables: 'Pytest unit suite + held-out benchmark reporting Precision, Recall, F1, mAP@0.5, OCR exact-match accuracy, and FPS.' },
  { phase: 10, title: 'Hardening & Deployment', duration: 'Days 22–24', deliverables: 'Retention purge cron, audit trails, reconnect stress tests, Docker Compose with GPU passthrough, access controls.' },
];

export const DEBUGGING_TIPS = [
  {
    symptom: 'CUDA out of memory / slow CPU FPS',
    fix: 'Switch vehicle detector from yolo11m.pt to yolov8n.pt, lower imgsz to 640, increase FRAME_SKIP=3, and pass half=True on NVIDIA GPUs.',
  },
  {
    symptom: 'EasyOCR reads O instead of 0 or B instead of 8',
    fix: 'Apply position-aware normalization strictly using Indian HSRP slot rules (letters in slots 0–1, digits in last 4 slots) and keep majority voting across 3–5 frames per Track ID.',
  },
  {
    symptom: 'RTSP stream freezes or drops after minutes',
    fix: 'Force TCP transport via OPENCV_FFMPEG_CAPTURE_OPTIONS="rtsp_transport;tcp", read in a dedicated producer thread, and reconnect with exponential backoff.',
  },
  {
    symptom: 'Auto-rickshaws misclassified as cars',
    fix: 'Standard COCO weights lack an auto-rickshaw class. Fine-tune YOLOv8s on 1,500+ labeled Indian traffic frames from IDD or Roboflow.',
  },
  {
    symptom: 'Duplicate vehicles logged while stopped at a gate',
    fix: 'Track unique Track IDs plus maintain a per-(camera_id, normalized_plate) cooldown dictionary (default 60–180 seconds) before DB inserts.',
  },
];

export const PYTHON_BLUEPRINT_FILES: BlueprintModuleFile[] = [
  {
    id: 'requirements',
    path: 'traffic-anpr-system/requirements.txt',
    title: 'requirements.txt',
    category: 'Setup',
    description: 'Pinned Python 3.11 dependencies for YOLOv8, OpenCV, EasyOCR, FastAPI, SQLAlchemy, Streamlit, and reporting.',
    code: `# Python 3.11 recommended
ultralytics==8.3.50
opencv-python-headless==4.10.0.84
numpy==1.26.4
easyocr==1.7.2
pytesseract==0.3.13
torch==2.5.1
torchvision==0.20.1
lapx==0.5.11

# Backend & Database
fastapi==0.115.6
uvicorn[standard]==0.34.0
sqlalchemy==2.0.36
psycopg2-binary==2.9.10
pydantic==2.10.3
python-dotenv==1.0.1
passlib[bcrypt]==1.7.4
python-jose[cryptography]==3.3.0

# Dashboard & Reporting
streamlit==1.41.1
pandas==2.2.3
plotly==5.24.1
reportlab==4.2.5
pytest==8.3.4
`,
  },
  {
    id: 'config',
    path: 'traffic-anpr-system/config.py',
    title: 'config.py',
    category: 'Core',
    description: 'Environment-driven settings for models, GPU/CPU selection, thresholds, cooldown, retention, and database URL.',
    code: `import os
from pathlib import Path
from dotenv import load_dotenv

load_dotenv()

BASE_DIR = Path(__file__).resolve().parent
STORAGE_DIR = BASE_DIR / "storage"
VEHICLE_IMG_DIR = STORAGE_DIR / "vehicle_images"
PLATE_IMG_DIR = STORAGE_DIR / "plate_images"
REPORT_DIR = STORAGE_DIR / "reports"
WEIGHTS_DIR = BASE_DIR / "weights"

for folder in (VEHICLE_IMG_DIR, PLATE_IMG_DIR, REPORT_DIR, WEIGHTS_DIR):
    folder.mkdir(parents=True, exist_ok=True)

# Model weights (place downloaded/fine-tuned files inside weights/)
VEHICLE_MODEL_PATH = os.getenv("VEHICLE_MODEL_PATH", str(WEIGHTS_DIR / "yolov8m.pt"))
PLATE_MODEL_PATH = os.getenv("PLATE_MODEL_PATH", str(WEIGHTS_DIR / "indian_plate_yolov8s.pt"))
DEVICE = os.getenv("INFERENCE_DEVICE", "cuda" if os.getenv("USE_GPU", "false").lower() == "true" else "cpu")

# Pipeline tuning
PROCESS_WIDTH = int(os.getenv("PROCESS_WIDTH", "960"))
FRAME_SKIP = int(os.getenv("FRAME_SKIP", "2"))
VEHICLE_CONF_THRESHOLD = float(os.getenv("VEHICLE_CONF_THRESHOLD", "0.45"))
PLATE_CONF_THRESHOLD = float(os.getenv("PLATE_CONF_THRESHOLD", "0.40"))
OCR_CONF_THRESHOLD = float(os.getenv("OCR_CONF_THRESHOLD", "0.60"))
DUPLICATE_COOLDOWN_SEC = int(os.getenv("DUPLICATE_COOLDOWN_SEC", "60"))
RETENTION_DAYS = int(os.getenv("RETENTION_DAYS", "30"))

# Database (SQLite default; set postgresql+psycopg2://... for production)
DATABASE_URL = os.getenv("DATABASE_URL", f"sqlite:///{BASE_DIR / 'traffic_anpr.db'}")
`,
  },
  {
    id: 'vehicle_detection',
    path: 'traffic-anpr-system/models/vehicle_detection.py',
    title: 'models/vehicle_detection.py',
    category: 'Vision',
    description: 'YOLOv8/YOLO11 vehicle detector with COCO class mapping and ByteTrack persistent tracking.',
    code: `from dataclasses import dataclass
from typing import List, Tuple
import numpy as np
from ultralytics import YOLO
import config

# COCO IDs mapped to traffic categories (add custom ID when fine-tuned for auto-rickshaw)
CLASS_MAP = {
    2: "Car",
    3: "Motorcycle",
    5: "Bus",
    7: "Truck",
}

@dataclass
class TrackedVehicle:
    track_id: int
    category: str
    confidence: float
    bbox: Tuple[int, int, int, int]  # (x1, y1, x2, y2)

class VehicleDetectorTracker:
    def __init__(self, model_path: str = config.VEHICLE_MODEL_PATH, device: str = config.DEVICE):
        self.model = YOLO(model_path)
        self.device = device
        self.target_classes = list(CLASS_MAP.keys())

    def detect_and_track(self, frame: np.ndarray) -> List[TrackedVehicle]:
        results = self.model.track(
            source=frame,
            persist=True,
            tracker="bytetrack.yaml",
            conf=config.VEHICLE_CONF_THRESHOLD,
            classes=self.target_classes,
            device=self.device,
            verbose=False,
        )
        output: List[TrackedVehicle] = []
        if not results or results[0].boxes is None:
            return output

        boxes = results[0].boxes
        if boxes.id is None:
            return output

        xyxy = boxes.xyxy.cpu().numpy().astype(int)
        ids = boxes.id.cpu().numpy().astype(int)
        confs = boxes.conf.cpu().numpy()
        clss = boxes.cls.cpu().numpy().astype(int)

        for box, track_id, conf, cls_id in zip(xyxy, ids, confs, clss):
            label = CLASS_MAP.get(int(cls_id), "Other")
            output.append(
                TrackedVehicle(
                    track_id=int(track_id),
                    category=label,
                    confidence=float(conf),
                    bbox=(int(box[0]), int(box[1]), int(box[2]), int(box[3])),
                )
            )
        return output
`,
  },
  {
    id: 'plate_detection',
    path: 'traffic-anpr-system/models/plate_detection.py',
    title: 'models/plate_detection.py',
    category: 'Vision',
    description: 'Specialized fine-tuned license plate localizer operating inside each detected vehicle crop.',
    code: `from typing import Optional, Tuple
import numpy as np
from ultralytics import YOLO
import config

class PlateDetector:
    def __init__(self, model_path: str = config.PLATE_MODEL_PATH, device: str = config.DEVICE):
        self.model = YOLO(model_path)
        self.device = device

    def locate_plate(self, vehicle_crop: np.ndarray) -> Optional[Tuple[int, int, int, int, float]]:
        if vehicle_crop.size == 0:
            return None
        results = self.model.predict(
            source=vehicle_crop,
            conf=config.PLATE_CONF_THRESHOLD,
            device=self.device,
            verbose=False,
        )
        if not results or results[0].boxes is None or len(results[0].boxes) == 0:
            return None

        best_idx = int(results[0].boxes.conf.argmax().item())
        box = results[0].boxes.xyxy[best_idx].cpu().numpy().astype(int)
        conf = float(results[0].boxes.conf[best_idx].item())
        h, w = vehicle_crop.shape[:2]
        x1, y1 = max(0, int(box[0])), max(0, int(box[1]))
        x2, y2 = min(w, int(box[2])), min(h, int(box[3]))
        if x2 - x1 < 20 or y2 - y1 < 8:
            return None
        return (x1, y1, x2, y2, conf)
`,
  },
  {
    id: 'preprocessing',
    path: 'traffic-anpr-system/recognition/image_preprocessing.py',
    title: 'recognition/image_preprocessing.py',
    category: 'Recognition',
    description: 'OpenCV multi-stage plate enhancement: upscaling, denoise, CLAHE grayscale, adaptive threshold, and sharpening.',
    code: `import cv2
import numpy as np

def preprocess_plate_variants(plate_crop: np.ndarray) -> dict:
    h, w = plate_crop.shape[:2]
    scale = max(1.0, 260.0 / max(w, 1))
    resized = cv2.resize(plate_crop, (int(w * scale), int(h * scale)), interpolation=cv2.INTER_CUBIC)

    gray = cv2.cvtColor(resized, cv2.COLOR_BGR2GRAY)
    denoised = cv2.bilateralFilter(gray, d=9, sigmaColor=75, sigmaSpace=75)

    clahe = cv2.createCLAHE(clipLimit=2.2, tileGridSize=(8, 8))
    enhanced = clahe.apply(denoised)

    adaptive = cv2.adaptiveThreshold(
        enhanced, 255, cv2.ADAPTIVE_THRESH_GAUSSIAN_C, cv2.THRESH_BINARY, 15, 5
    )

    kernel = np.array([[0, -1, 0], [-1, 5, -1], [0, -1, 0]])
    sharpened = cv2.filter2D(enhanced, -1, kernel)

    return {
        "resized": resized,
        "gray_clahe": enhanced,
        "denoised": denoised,
        "adaptive": adaptive,
        "sharpened": sharpened,
    }
`,
  },
  {
    id: 'validator',
    path: 'traffic-anpr-system/recognition/plate_validation.py',
    title: 'recognition/plate_validation.py',
    category: 'Recognition',
    description: 'Indian HSRP, BH Series, and soft legacy validator with all state/UT prefixes and OCR homoglyph checks.',
    code: `import re
from dataclasses import dataclass

INDIAN_STATES = {
    "AN", "AP", "AR", "AS", "BR", "CG", "CH", "DD", "DL", "DN", "GA", "GJ",
    "HP", "HR", "JH", "JK", "KA", "KL", "LA", "LD", "MH", "ML", "MN", "MP",
    "MZ", "NL", "OD", "OR", "PB", "PY", "RJ", "SK", "TN", "TR", "TS", "TG",
    "UK", "UA", "UP", "WB",
}

RE_STATE = re.compile(r"^[A-Z]{2}[0-9]{1,2}[A-Z]{0,3}[0-9]{4}$")
RE_BH = re.compile(r"^[0-9]{2}BH[0-9]{4}[A-Z]{2}$")
RE_TEMP = re.compile(r"^T[0-9]{4}[A-Z]{2}[0-9]{4}[A-Z]{0,2}$")

TO_DIGIT = {"O": "0", "Q": "0", "I": "1", "L": "1", "Z": "2", "S": "5", "B": "8"}
TO_LETTER = {"0": "O", "1": "I", "2": "Z", "5": "S", "8": "B"}

@dataclass
class ValidationResult:
    normalized: str
    plate_format: str
    state_code: str
    status: str  # verified | review | rejected

def clean_plate(raw: str) -> str:
    txt = re.sub(r"\\bIND\\b", "", raw.upper())
    return re.sub(r"[^A-Z0-9]", "", txt)

def validate_indian_plate(raw: str, ocr_conf: float, min_conf: float = 0.60) -> ValidationResult:
    cleaned = clean_plate(raw)
    if len(cleaned) < 4:
        return ValidationResult(cleaned, "Unverified", "", "rejected")

    # BH series check
    if len(cleaned) == 10 and cleaned[2:4] == "BH":
        chars = list(cleaned)
        for i in (0, 1, 4, 5, 6, 7):
            chars[i] = TO_DIGIT.get(chars[i], chars[i])
        for i in (8, 9):
            chars[i] = TO_LETTER.get(chars[i], chars[i])
        cand = "".join(chars)
        if RE_BH.match(cand):
            status = "verified" if ocr_conf >= min_conf else "review"
            return ValidationResult(cand, "BH Series", "BH", status)

    # Standard State HSRP check
    if len(cleaned) >= 8:
        chars = list(cleaned)
        for i in (0, 1):
            chars[i] = TO_LETTER.get(chars[i], chars[i])
        for i in range(len(chars) - 4, len(chars)):
            chars[i] = TO_DIGIT.get(chars[i], chars[i])
        cand = "".join(chars)
        if RE_STATE.match(cand) and cand[:2] in INDIAN_STATES:
            status = "verified" if ocr_conf >= min_conf else "review"
            return ValidationResult(cand, "Standard State", cand[:2], status)

    if RE_TEMP.match(cleaned):
        return ValidationResult(cleaned, "Temporary", "", "review")

    if 6 <= len(cleaned) <= 12 and re.search(r"[A-Z]", cleaned) and re.search(r"[0-9]", cleaned):
        prefix = cleaned[:2] if cleaned[:2] in INDIAN_STATES else ""
        return ValidationResult(cleaned, "Legacy / Special", prefix, "review")

    return ValidationResult(cleaned, "Unverified", "", "rejected")
`,
  },
  {
    id: 'ocr_engine',
    path: 'traffic-anpr-system/recognition/ocr_engine.py',
    title: 'recognition/ocr_engine.py',
    category: 'Recognition',
    description: 'EasyOCR primary engine with Tesseract fallback and best-variant confidence scoring.',
    code: `import easyocr
import pytesseract
import numpy as np
from recognition.image_preprocessing import preprocess_plate_variants
from recognition.plate_validation import validate_indian_plate

class PlateOCREngine:
    def __init__(self, use_gpu: bool = False, use_tesseract_fallback: bool = True):
        self.reader = easyocr.Reader(["en"], gpu=use_gpu)
        self.use_tesseract_fallback = use_tesseract_fallback

    def read_plate(self, plate_bgr: np.ndarray, min_conf: float = 0.60):
        variants = preprocess_plate_variants(plate_bgr)
        best = ("", 0.0, None)

        for key in ("gray_clahe", "sharpened", "adaptive"):
            img = variants[key]
            results = self.reader.readtext(
                img,
                allowlist="ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789 ",
                detail=1,
            )
            if not results:
                continue
            text = " ".join(r[1] for r in results)
            conf = sum(float(r[2]) for r in results) / len(results)
            val = validate_indian_plate(text, conf, min_conf)
            score = conf + (0.15 if val.status == "verified" else 0.0)
            if score > best[1]:
                best = (text, conf, val)

        # Optional Tesseract fallback on low-confidence crops
        if self.use_tesseract_fallback and best[1] < 0.55:
            tess_txt = pytesseract.image_to_string(
                variants["adaptive"],
                config="--oem 3 --psm 7 -c tessedit_char_whitelist=ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789",
            ).strip()
            if tess_txt:
                val = validate_indian_plate(tess_txt, 0.50, min_conf)
                if val.status != "rejected" and (best[2] is None or best[2].status == "rejected"):
                    best = (tess_txt, 0.50, val)

        return best  # (raw_text, ocr_confidence, ValidationResult)
`,
  },
  {
    id: 'db_models',
    path: 'traffic-anpr-system/database/models.py',
    title: 'database/models.py',
    category: 'Database',
    description: 'SQLAlchemy ORM schema supporting SQLite (dev) and PostgreSQL (production).',
    code: `from datetime import datetime
from sqlalchemy import Column, DateTime, Float, ForeignKey, Integer, String, Boolean, create_engine
from sqlalchemy.orm import declarative_base, relationship, sessionmaker
import config

Base = declarative_base()

class Camera(Base):
    __tablename__ = "cameras"
    id = Column(Integer, primary_key=True, index=True)
    name = Column(String(80), nullable=False)
    location = Column(String(120), nullable=False)
    source_uri_redacted = Column(String(200), nullable=False)
    has_credentials = Column(Boolean, default=False)
    status = Column(String(24), default="active")
    created_at = Column(DateTime, default=datetime.utcnow)

class Vehicle(Base):
    __tablename__ = "vehicles"
    id = Column(Integer, primary_key=True, index=True)
    registration_number = Column(String(20), unique=True, index=True, nullable=False)
    category = Column(String(32), nullable=False)
    plate_format = Column(String(32), default="Unverified")
    validation_status = Column(String(20), default="review")
    first_detected_at = Column(DateTime, default=datetime.utcnow)
    last_detected_at = Column(DateTime, default=datetime.utcnow)
    best_confidence = Column(Float, default=0.0)
    detections = relationship("DetectionRecord", back_populates="vehicle")

class DetectionRecord(Base):
    __tablename__ = "detection_records"
    id = Column(Integer, primary_key=True, index=True)
    vehicle_id = Column(Integer, ForeignKey("vehicles.id"), nullable=False)
    camera_id = Column(Integer, ForeignKey("cameras.id"), nullable=False)
    detected_at = Column(DateTime, default=datetime.utcnow, index=True)
    direction = Column(String(16), default="unknown")
    plate_image_path = Column(String(255), default="")
    vehicle_image_path = Column(String(255), default="")
    ocr_confidence = Column(Float, default=0.0)
    vehicle = relationship("Vehicle", back_populates="detections")

engine = create_engine(
    config.DATABASE_URL,
    connect_args={"check_same_thread": False} if config.DATABASE_URL.startswith("sqlite") else {},
)
SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)

def init_db():
    Base.metadata.create_all(bind=engine)
`,
  },
  {
    id: 'camera_stream',
    path: 'traffic-anpr-system/camera/video_stream.py',
    title: 'camera/video_stream.py',
    category: 'Vision',
    description: 'Resilient OpenCV capture wrapper supporting webcams, RTSP/CCTV streams (TCP), and video files with reconnect backoff.',
    code: `import os
import time
import cv2

os.environ.setdefault("OPENCV_FFMPEG_CAPTURE_OPTIONS", "rtsp_transport;tcp")

class ResilientVideoStream:
    def __init__(self, source, max_retries: int = 5):
        self.source = int(source) if str(source).isdigit() else source
        self.max_retries = max_retries
        self.cap = None
        self._connect()

    def _connect(self):
        if self.cap is not None:
            self.cap.release()
        self.cap = cv2.VideoCapture(self.source)
        self.cap.set(cv2.CAP_PROP_BUFFERSIZE, 2)

    def read(self):
        retries = 0
        while retries < self.max_retries:
            ok, frame = self.cap.read()
            if ok and frame is not None:
                return True, frame
            # Stop on end-of-file for recorded video files
            if isinstance(self.source, str) and os.path.isfile(self.source):
                return False, None
            retries += 1
            time.sleep(min(2 ** retries, 10))
            self._connect()
        return False, None

    def release(self):
        if self.cap is not None:
            self.cap.release()
`,
  },
  {
    id: 'readme',
    path: 'traffic-anpr-system/README.md',
    title: 'README.md',
    category: 'Setup',
    description: 'Setup commands, weight download paths, training command, evaluation checklist, and launch instructions.',
    code: `# Traffic Monitoring & Indian ANPR System (Python)

## 1. Environment Setup (Python 3.11)
python -m venv .venv
source .venv/bin/activate   # Windows: .venv\\Scripts\\activate
pip install --upgrade pip
pip install -r requirements.txt

## 2. System Dependency (Optional Tesseract Fallback)
# Ubuntu/Debian: sudo apt-get install -y tesseract-ocr
# macOS: brew install tesseract

## 3. Model Weights Placement
mkdir -p weights
# Vehicle detector (auto-downloads via Ultralytics on first run):
python -c "from ultralytics import YOLO; YOLO('yolov8m.pt')"
mv yolov8m.pt weights/

# Fine-tune license plate detector on DataCluster / Roboflow dataset:
yolo detect train model=yolov8s.pt data=path/to/indian_plates/data.yaml epochs=60 imgsz=640
cp runs/detect/train/weights/best.pt weights/indian_plate_yolov8s.pt

## 4. Database & Launch
python -c "from database.models import init_db; init_db()"
uvicorn app:app --host 0.0.0.0 --port 8000
streamlit run dashboard/main_dashboard.py

## 5. Security & Lawful Use
- Keep RTSP credentials in environment variables; never commit .env or log raw RTSP URLs.
- Enforce dashboard authentication and retention cleanup cron before production deployment.
`,
  },
];
