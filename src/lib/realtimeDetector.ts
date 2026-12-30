import type { VehicleCategory } from '@/src/types/anpr';

export interface LocalVehicleBox {
  category: VehicleCategory;
  confidence: number;
  box: [number, number, number, number]; // [ymin, xmin, ymax, xmax] normalized 0..1000
}

type CocoModel = {
  detect: (
    img: HTMLVideoElement | HTMLImageElement | HTMLCanvasElement,
    maxNumBoxes?: number,
    minScore?: number,
  ) => Promise<Array<{ bbox: [number, number, number, number]; class: string; score: number }>>;
};

let modelPromise: Promise<CocoModel> | null = null;
let loadedBackend = '';

const CLASS_MAP: Record<string, VehicleCategory> = {
  car: 'Car',
  motorcycle: 'Motorcycle',
  bus: 'Bus',
  truck: 'Truck',
};

export function getLoadedBackend(): string {
  return loadedBackend;
}

/**
 * Lazily loads TensorFlow.js + COCO-SSD (lite_mobilenet_v2) for zero-latency
 * in-browser real-time vehicle detection and tracking.
 */
export async function loadRealtimeDetector(): Promise<CocoModel> {
  if (modelPromise) return modelPromise;

  modelPromise = (async () => {
    const tf = await import('@tensorflow/tfjs');
    try {
      await tf.setBackend('webgl');
      await tf.ready();
      loadedBackend = 'WebGL';
    } catch {
      await tf.setBackend('cpu');
      await tf.ready();
      loadedBackend = 'CPU';
    }

    const cocoSsd = await import('@tensorflow-models/coco-ssd');
    const model = await cocoSsd.load({ base: 'lite_mobilenet_v2' });
    return model as unknown as CocoModel;
  })().catch((err) => {
    modelPromise = null;
    throw err;
  });

  return modelPromise;
}

/**
 * Runs a single fast local detection pass on the current video/image/canvas frame.
 */
export async function detectVehiclesLocal(
  model: CocoModel,
  source: HTMLVideoElement | HTMLImageElement | HTMLCanvasElement,
  naturalW: number,
  naturalH: number,
  minScore: number,
): Promise<LocalVehicleBox[]> {
  if (!naturalW || !naturalH) return [];
  const raw = await model.detect(source, 25, Math.max(0.25, Math.min(0.85, minScore)));

  const results: LocalVehicleBox[] = [];
  for (const pred of raw) {
    const category = CLASS_MAP[pred.class];
    if (!category) continue;
    const [bx, by, bw, bh] = pred.bbox;
    if (bw < 16 || bh < 16) continue;

    const ymin = Math.max(0, Math.min(1000, (by / naturalH) * 1000));
    const xmin = Math.max(0, Math.min(1000, (bx / naturalW) * 1000));
    const ymax = Math.max(0, Math.min(1000, ((by + bh) / naturalH) * 1000));
    const xmax = Math.max(0, Math.min(1000, ((bx + bw) / naturalW) * 1000));

    if (ymax <= ymin || xmax <= xmin) continue;

    results.push({
      category,
      confidence: Math.max(0, Math.min(1, pred.score)),
      box: [ymin, xmin, ymax, xmax],
    });
  }

  return results;
}
