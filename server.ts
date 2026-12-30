import 'dotenv/config';
import express, { type Request, type Response } from 'express';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import { GoogleGenAI } from '@google/genai';
import { z } from 'zod';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === 'production';

const app = express();
app.disable('x-powered-by');
app.use(express.json({ limit: '12mb' }));

// Shared server-side Gemini client (cached to reuse keep-alive connections)
let cachedAiClient: GoogleGenAI | null = null;
let cachedApiKey: string | undefined;

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is not configured in the server environment.');
  }
  if (!cachedAiClient || cachedApiKey !== apiKey) {
    cachedAiClient = new GoogleGenAI({
      apiKey,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });
    cachedApiKey = apiKey;
  }
  return cachedAiClient;
}

const analyzeRequestSchema = z.object({
  imageBase64: z.string().min(100, 'Image payload is required').max(10_000_000, 'Image payload exceeds 10MB limit'),
  mimeType: z.enum(['image/jpeg', 'image/png', 'image/webp']).default('image/jpeg'),
  detectionThreshold: z.number().min(0.1).max(0.99).optional().default(0.4),
  ocrThreshold: z.number().min(0.1).max(0.99).optional().default(0.4),
  fastMode: z.boolean().optional().default(true),
});

const detectionResponseSchema = {
  type: 'object',
  properties: {
    vehicles: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          category: {
            type: 'string',
            enum: ['Car', 'Motorcycle', 'Bus', 'Truck', 'Auto-Rickshaw', 'Other'],
          },
          confidence: { type: 'number' },
          box: {
            type: 'array',
            items: { type: 'number' },
          },
          plate: {
            type: 'object',
            properties: {
              detected: { type: 'boolean' },
              rawText: { type: 'string' },
              ocrConfidence: { type: 'number' },
              box: {
                type: 'array',
                items: { type: 'number' },
              },
              plateColorHint: {
                type: 'string',
                enum: ['white', 'yellow', 'green', 'red', 'black', 'blue', 'unknown'],
              },
              readability: {
                type: 'string',
                enum: ['clear', 'low-light', 'blurred', 'partial'],
              },
            },
            required: ['detected', 'rawText', 'ocrConfidence', 'box', 'plateColorHint', 'readability'],
          },
        },
        required: ['category', 'confidence', 'box', 'plate'],
      },
    },
    lightingCondition: {
      type: 'string',
      enum: ['daylight', 'dusk', 'night', 'indoor', 'overexposed'],
    },
  },
  required: ['vehicles', 'lightingCondition'],
} as const;

const SYSTEM_INSTRUCTION = `Indian traffic vehicle detector & ANPR engine. Return JSON only.
Rules:
- Classify every visible motor vehicle: Car, Motorcycle, Bus, Truck, Auto-Rickshaw, or Other.
- Normalized boxes [ymin, xmin, ymax, xmax] in 0..1000 integers (0,0 top-left).
- For each vehicle with a visible plate, give tight plate box [ymin, xmin, ymax, xmax] and exact readable text (Indian formats like GJ01AB1234, MH12EF1234, DL8CAF1234, 22BH1234AA).
- Never guess or hallucinate unreadable text: return "" and low ocrConfidence (<=0.25). Ignore road signs/badges.
- plateColorHint: white (private), yellow (commercial), green (EV), red (temp), black (rental), blue (diplomatic), or unknown.
- Report lightingCondition and readability accurately.`;

app.get('/api/health', (_req: Request, res: Response) => {
  res.json({
    ok: true,
    visionConfigured: Boolean(process.env.GEMINI_API_KEY),
  });
});

app.post('/api/anpr/analyze', async (req: Request, res: Response) => {
  const parsed = analyzeRequestSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      error: 'Invalid analysis request payload.',
      details: parsed.error.flatten().fieldErrors,
    });
    return;
  }

  const { imageBase64, mimeType, detectionThreshold, fastMode } = parsed.data;
  const cleanBase64 = imageBase64.replace(/^data:image\/[a-zA-Z]+;base64,/, '');
  const startedAt = Date.now();

  try {
    const ai = getGeminiClient();
    const interaction = await ai.interactions.create({
      model: fastMode ? 'gemini-3.5-flash-lite' : 'gemini-helium',
      system_instruction: SYSTEM_INSTRUCTION,
      input: [
        {
          type: 'image',
          mime_type: mimeType,
          data: cleanBase64,
        },
        {
          type: 'text',
          text: 'Detect vehicles and readable Indian license plates.',
        },
      ],
      generation_config: {
        thinking_level: 'minimal',
      },
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: detectionResponseSchema,
      },
      store: false,
    });

    const rawText = interaction.output_text?.trim();
    if (!rawText) {
      res.status(502).json({
        error: 'Vision model returned an empty response. Please retry with a clearer frame.',
      });
      return;
    }

    let result: { vehicles?: unknown[]; lightingCondition?: string };
    try {
      result = JSON.parse(rawText);
    } catch {
      res.status(502).json({
        error: 'Vision model returned malformed JSON output.',
      });
      return;
    }

    const clamp = (val: unknown, min: number, max: number) => {
      const n = typeof val === 'number' && Number.isFinite(val) ? val : min;
      return Math.max(min, Math.min(max, n));
    };

    const sanitizeBox = (box: unknown): [number, number, number, number] => {
      if (!Array.isArray(box) || box.length !== 4) return [0, 0, 0, 0];
      const y1 = clamp(box[0], 0, 1000);
      const x1 = clamp(box[1], 0, 1000);
      const y2 = clamp(box[2], 0, 1000);
      const x2 = clamp(box[3], 0, 1000);
      return [Math.min(y1, y2), Math.min(x1, x2), Math.max(y1, y2), Math.max(x1, x2)];
    };

    const allowedCategories = new Set(['Car', 'Motorcycle', 'Bus', 'Truck', 'Auto-Rickshaw', 'Other']);
    const allowedColors = new Set(['white', 'yellow', 'green', 'red', 'black', 'blue', 'unknown']);
    const allowedReadability = new Set(['clear', 'low-light', 'blurred', 'partial']);

    const vehicles = (Array.isArray(result.vehicles) ? result.vehicles : [])
      .map((item) => {
        const v = item as Record<string, unknown>;
        const p = (v.plate || {}) as Record<string, unknown>;
        const confidence = clamp(v.confidence, 0, 1);
        const category = typeof v.category === 'string' && allowedCategories.has(v.category) ? v.category : 'Other';
        const box = sanitizeBox(v.box);
        const plateBox = sanitizeBox(p.box);
        const hasValidPlateBox = plateBox[2] > plateBox[0] && plateBox[3] > plateBox[1];
        const ocrConfidence = clamp(p.ocrConfidence, 0, 1);
        const plateRaw = typeof p.rawText === 'string' ? p.rawText.slice(0, 40) : '';
        const plateColorHint = typeof p.plateColorHint === 'string' && allowedColors.has(p.plateColorHint) ? p.plateColorHint : 'unknown';
        const readability = typeof p.readability === 'string' && allowedReadability.has(p.readability) ? p.readability : 'clear';

        return {
          category,
          confidence,
          box,
          plate: {
            detected: Boolean(p.detected) && (hasValidPlateBox || plateRaw.trim().length > 0),
            rawText: plateRaw,
            ocrConfidence,
            box: plateBox,
            plateColorHint,
            readability,
          },
        };
      })
      .filter((v) => v.confidence >= detectionThreshold && v.box[2] > v.box[0] && v.box[3] > v.box[1]);

    res.json({
      vehicles,
      lightingCondition: typeof result.lightingCondition === 'string' ? result.lightingCondition : 'daylight',
      processingMs: Date.now() - startedAt,
    });
  } catch (err: unknown) {
    sendVisionError(res, err, 'ANPR analysis error');
  }
});

const readPlateRequestSchema = z.object({
  imageBase64: z.string().min(60, 'Crop payload is required').max(3_000_000, 'Crop payload exceeds 3MB limit'),
  mimeType: z.enum(['image/jpeg', 'image/png', 'image/webp']).default('image/jpeg'),
});

const readPlatesBatchSchema = z.object({
  crops: z
    .array(
      z.object({
        trackId: z.number().int().nonnegative(),
        imageBase64: z.string().min(60).max(2_500_000),
        mimeType: z.enum(['image/jpeg', 'image/png', 'image/webp']).default('image/jpeg'),
      }),
    )
    .min(1)
    .max(4),
});

const plateOnlyResponseSchema = {
  type: 'object',
  properties: {
    detected: { type: 'boolean' },
    rawText: { type: 'string' },
    ocrConfidence: { type: 'number' },
    box: {
      type: 'array',
      items: { type: 'number' },
    },
    plateColorHint: {
      type: 'string',
      enum: ['white', 'yellow', 'green', 'red', 'black', 'blue', 'unknown'],
    },
    readability: {
      type: 'string',
      enum: ['clear', 'low-light', 'blurred', 'partial'],
    },
  },
  required: ['detected', 'rawText', 'ocrConfidence', 'box', 'plateColorHint', 'readability'],
} as const;

const platesBatchResponseSchema = {
  type: 'object',
  properties: {
    results: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          trackId: { type: 'number' },
          detected: { type: 'boolean' },
          rawText: { type: 'string' },
          ocrConfidence: { type: 'number' },
          box: {
            type: 'array',
            items: { type: 'number' },
          },
          plateColorHint: {
            type: 'string',
            enum: ['white', 'yellow', 'green', 'red', 'black', 'blue', 'unknown'],
          },
          readability: {
            type: 'string',
            enum: ['clear', 'low-light', 'blurred', 'partial'],
          },
        },
        required: ['trackId', 'detected', 'rawText', 'ocrConfidence', 'box', 'plateColorHint', 'readability'],
      },
    },
  },
  required: ['results'],
} as const;

const PLATE_SYSTEM_INSTRUCTION = `Read the Indian license plate on this cropped vehicle. Return JSON only.
Rules:
- Exact characters only (formats like GJ01AB1234, MH12EF1234, DL8CAF1234, 22BH1234AA). Never guess unreadable text: return "" and ocrConfidence <= 0.25.
- box: tight plate [ymin, xmin, ymax, xmax] in 0..1000 relative to this crop.
- plateColorHint: white, yellow, green, red, black, blue, or unknown. Ignore bumper badges/text.`;

const BATCH_PLATE_SYSTEM_INSTRUCTION = `You receive 1-4 cropped vehicle images, each preceded by its trackId label. Read the Indian license plate on each vehicle and return JSON with one entry per trackId.
Rules:
- Exact characters only (e.g. GJ01AB1234, MH12EF1234, DL8CAF1234, 22BH1234AA). Never guess unreadable text: return "" and ocrConfidence <= 0.25.
- box: tight plate [ymin, xmin, ymax, xmax] in 0..1000 relative to that vehicle's crop.
- plateColorHint: white, yellow, green, red, black, blue, or unknown. Ignore bumper badges/text.`;

// Lightweight server-side pacing guard to respect Free Tier RPM limits (~13 RPM max)
const MIN_OCR_GAP_MS = 4200;
let lastOcrRequestAtMs = 0;
let rateLimitCooldownUntilMs = 0;

function parseRetryAfterSec(message: string): number {
  const match = /retry\s+in\s+([0-9]+(?:\.[0-9]+)?)\s*s/i.exec(message);
  if (match) {
    return Math.max(4, Math.min(90, Math.ceil(Number(match[1]))));
  }
  return 15;
}

function sanitizePlateObj(p: Record<string, unknown>) {
  const clamp = (val: unknown, min: number, max: number) => {
    const n = typeof val === 'number' && Number.isFinite(val) ? val : min;
    return Math.max(min, Math.min(max, n));
  };
  const rawBox = Array.isArray(p.box) && p.box.length === 4 ? p.box : [0, 0, 0, 0];
  const y1 = clamp(rawBox[0], 0, 1000);
  const x1 = clamp(rawBox[1], 0, 1000);
  const y2 = clamp(rawBox[2], 0, 1000);
  const x2 = clamp(rawBox[3], 0, 1000);
  const plateBox: [number, number, number, number] = [
    Math.min(y1, y2),
    Math.min(x1, x2),
    Math.max(y1, y2),
    Math.max(x1, x2),
  ];
  const hasValidBox = plateBox[2] > plateBox[0] && plateBox[3] > plateBox[1];
  const plateRaw = typeof p.rawText === 'string' ? p.rawText.slice(0, 40) : '';
  const allowedColors = new Set(['white', 'yellow', 'green', 'red', 'black', 'blue', 'unknown']);
  const allowedReadability = new Set(['clear', 'low-light', 'blurred', 'partial']);
  return {
    detected: Boolean(p.detected) && (hasValidBox || plateRaw.trim().length > 0),
    rawText: plateRaw,
    ocrConfidence: clamp(p.ocrConfidence, 0, 1),
    box: plateBox,
    plateColorHint: typeof p.plateColorHint === 'string' && allowedColors.has(p.plateColorHint) ? p.plateColorHint : 'unknown',
    readability: typeof p.readability === 'string' && allowedReadability.has(p.readability) ? p.readability : 'clear',
  };
}

function sendVisionError(res: Response, err: unknown, label: string) {
  const message = err instanceof Error ? err.message : 'Vision request failed.';
  const isRateLimit = /429|RESOURCE_EXHAUSTED|rate limit/i.test(message);
  if (isRateLimit) {
    const retryAfterSec = parseRetryAfterSec(message);
    rateLimitCooldownUntilMs = Math.max(rateLimitCooldownUntilMs, Date.now() + retryAfterSec * 1000);
    res.setHeader('Retry-After', String(retryAfterSec));
    res.status(429).json({
      error: `Vision API rate limit reached (Free Tier 15 RPM). Retrying automatically in ${retryAfterSec}s.`,
      retryAfterSec,
    });
    return;
  }
  console.error(`${label}:`, message);
  const isMissingKey = message.includes('GEMINI_API_KEY');
  const isAuth = /401|403|PERMISSION_DENIED|API_KEY_INVALID/i.test(message);
  res.status(isMissingKey ? 500 : isAuth ? 502 : 500).json({
    error: isMissingKey
      ? 'Server GEMINI_API_KEY is missing. Configure it in Settings > Secrets.'
      : isAuth
        ? 'Vision API rejected the request (check API key in Settings > Secrets).'
        : `${label}: ${message}`,
  });
}

function checkOcrPacing(res: Response): boolean {
  const now = Date.now();
  if (now < rateLimitCooldownUntilMs) {
    const retryAfterSec = Math.max(1, Math.ceil((rateLimitCooldownUntilMs - now) / 1000));
    res.setHeader('Retry-After', String(retryAfterSec));
    res.status(429).json({
      error: `Rate limit cooldown active. Retrying in ${retryAfterSec}s.`,
      retryAfterSec,
    });
    return false;
  }
  const elapsed = now - lastOcrRequestAtMs;
  if (elapsed < MIN_OCR_GAP_MS) {
    const retryAfterSec = Math.max(1, Math.ceil((MIN_OCR_GAP_MS - elapsed) / 1000));
    res.setHeader('Retry-After', String(retryAfterSec));
    res.status(429).json({
      error: `Pacing OCR requests to avoid Free Tier limits. Next read in ${retryAfterSec}s.`,
      retryAfterSec,
    });
    return false;
  }
  lastOcrRequestAtMs = now;
  return true;
}

app.post('/api/anpr/read-plates', async (req: Request, res: Response) => {
  const parsed = readPlatesBatchSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid plate batch payload.' });
    return;
  }
  if (!checkOcrPacing(res)) return;

  const { crops } = parsed.data;
  const startedAt = Date.now();

  try {
    const ai = getGeminiClient();
    const inputBlocks: Array<
      | { type: 'text'; text: string }
      | { type: 'image'; mime_type: 'image/jpeg' | 'image/png' | 'image/webp'; data: string }
    > = [];
    for (const crop of crops) {
      inputBlocks.push({ type: 'text', text: `trackId=${crop.trackId}` });
      inputBlocks.push({
        type: 'image',
        mime_type: crop.mimeType,
        data: crop.imageBase64.replace(/^data:image\/[a-zA-Z]+;base64,/, ''),
      });
    }
    inputBlocks.push({ type: 'text', text: 'Return JSON array of plate reads keyed by trackId.' });

    const interaction = await ai.interactions.create({
      model: 'gemini-3.5-flash-lite',
      system_instruction: BATCH_PLATE_SYSTEM_INSTRUCTION,
      input: inputBlocks,
      generation_config: { thinking_level: 'minimal' },
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: platesBatchResponseSchema,
      },
      store: false,
    });

    const rawText = interaction.output_text?.trim();
    if (!rawText) {
      res.status(502).json({ error: 'Plate batch reader returned an empty response.' });
      return;
    }

    let parsedJson: { results?: unknown[] };
    try {
      parsedJson = JSON.parse(rawText) as { results?: unknown[] };
    } catch {
      res.status(502).json({ error: 'Plate batch reader returned malformed JSON.' });
      return;
    }

    const allowedIds = new Set(crops.map((c) => c.trackId));
    const results = (Array.isArray(parsedJson.results) ? parsedJson.results : [])
      .map((entry) => {
        const rec = entry as Record<string, unknown>;
        const trackId = Number(rec.trackId);
        if (!Number.isFinite(trackId) || !allowedIds.has(trackId)) return null;
        return {
          trackId,
          plate: sanitizePlateObj(rec),
        };
      })
      .filter((item): item is NonNullable<typeof item> => item !== null);

    res.json({
      results,
      processingMs: Date.now() - startedAt,
    });
  } catch (err: unknown) {
    sendVisionError(res, err, 'ANPR read-plates error');
  }
});

app.post('/api/anpr/read-plate', async (req: Request, res: Response) => {
  const parsed = readPlateRequestSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid plate crop payload.' });
    return;
  }
  if (!checkOcrPacing(res)) return;

  const { imageBase64, mimeType } = parsed.data;
  const cleanBase64 = imageBase64.replace(/^data:image\/[a-zA-Z]+;base64,/, '');
  const startedAt = Date.now();

  try {
    const ai = getGeminiClient();
    const interaction = await ai.interactions.create({
      model: 'gemini-3.5-flash-lite',
      system_instruction: PLATE_SYSTEM_INSTRUCTION,
      input: [
        { type: 'image', mime_type: mimeType, data: cleanBase64 },
        { type: 'text', text: 'Read plate.' },
      ],
      generation_config: { thinking_level: 'minimal' },
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: plateOnlyResponseSchema,
      },
      store: false,
    });

    const rawText = interaction.output_text?.trim();
    if (!rawText) {
      res.status(502).json({ error: 'Plate reader returned an empty response.' });
      return;
    }

    let p: Record<string, unknown>;
    try {
      p = JSON.parse(rawText) as Record<string, unknown>;
    } catch {
      res.status(502).json({ error: 'Plate reader returned malformed JSON.' });
      return;
    }

    res.json({
      plate: sanitizePlateObj(p),
      processingMs: Date.now() - startedAt,
    });
  } catch (err: unknown) {
    sendVisionError(res, err, 'ANPR read-plate error');
  }
});

async function startServer() {
  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir));
      app.get('*', (_req: Request, res: Response) => {
        res.sendFile(path.join(distDir, 'index.html'));
      });
    }
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`VahanSight ANPR server listening on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
