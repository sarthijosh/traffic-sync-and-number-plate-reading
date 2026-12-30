import type { PlateColorHint, PlateFormat, ValidationStatus } from '@/src/types/anpr';

// All 28 Indian States and 8 Union Territories RTO prefix codes (+ legacy/special prefixes)
export const INDIAN_STATE_CODES: Record<string, string> = {
  AN: 'Andaman & Nicobar Islands',
  AP: 'Andhra Pradesh',
  AR: 'Arunachal Pradesh',
  AS: 'Assam',
  BR: 'Bihar',
  CG: 'Chhattisgarh',
  CH: 'Chandigarh',
  DD: 'Daman & Diu',
  DL: 'Delhi',
  DN: 'Dadra & Nagar Haveli',
  GA: 'Goa',
  GJ: 'Gujarat',
  HP: 'Himachal Pradesh',
  HR: 'Haryana',
  JH: 'Jharkhand',
  JK: 'Jammu & Kashmir',
  KA: 'Karnataka',
  KL: 'Kerala',
  LA: 'Ladakh',
  LD: 'Lakshadweep',
  MH: 'Maharashtra',
  ML: 'Meghalaya',
  MN: 'Manipur',
  MP: 'Madhya Pradesh',
  MZ: 'Mizoram',
  NL: 'Nagaland',
  OD: 'Odisha',
  OR: 'Odisha (Legacy)',
  PB: 'Punjab',
  PY: 'Puducherry',
  RJ: 'Rajasthan',
  SK: 'Sikkim',
  TN: 'Tamil Nadu',
  TR: 'Tripura',
  TS: 'Telangana',
  TG: 'Telangana',
  UK: 'Uttarakhand',
  UA: 'Uttarakhand (Legacy)',
  UP: 'Uttar Pradesh',
  WB: 'West Bengal',
};

// Regex patterns for Indian registration systems
export const RE_STANDARD_STATE = /^[A-Z]{2}[0-9]{1,2}[A-Z]{0,3}[0-9]{4}$/;
export const RE_BH_SERIES = /^[0-9]{2}BH[0-9]{4}[A-Z]{2}$/;
export const RE_DIPLOMATIC = /^[0-9]{1,3}(CD|CC|UN)[0-9]{1,4}$/;
export const RE_TEMPORARY = /^T[0-9]{4}[A-Z]{2}[0-9]{4}[A-Z]{0,2}$/;
export const RE_DEFENCE = /^[0-9]{2}[A-Z][0-9]{6}[A-Z]$/;

// Conservative character confusion correction strictly by slot type
const TO_DIGIT: Record<string, string> = {
  O: '0',
  Q: '0',
  D: '0',
  I: '1',
  L: '1',
  Z: '2',
  S: '5',
  B: '8',
};

const TO_LETTER: Record<string, string> = {
  '0': 'O',
  '1': 'I',
  '2': 'Z',
  '5': 'S',
  '8': 'B',
};

export interface PlateValidationResult {
  rawText: string;
  normalizedPlate: string;
  displayPlate: string;
  plateFormat: PlateFormat;
  stateCode: string;
  stateName: string;
  validationStatus: ValidationStatus;
  confidenceAdjusted: number;
  notes: string[];
}

export function cleanRawPlateText(raw: string): string {
  return raw
    .toUpperCase()
    .replace(/\bIND\b/g, '')
    .replace(/[^A-Z0-9]/g, '')
    .trim();
}

function tryPositionAwareNormalize(text: string): { candidate: string; corrected: boolean } {
  if (text.length < 7 || text.length > 12) {
    return { candidate: text, corrected: false };
  }
  const chars = text.split('');
  let corrected = false;

  // Attempt BH series normalization: YY BH #### XX
  if (chars.length === 10 && chars.slice(2, 4).join('') === 'BH') {
    for (const i of [0, 1, 4, 5, 6, 7]) {
      if (TO_DIGIT[chars[i]]) {
        chars[i] = TO_DIGIT[chars[i]];
        corrected = true;
      }
    }
    for (const i of [8, 9]) {
      if (TO_LETTER[chars[i]]) {
        chars[i] = TO_LETTER[chars[i]];
        corrected = true;
      }
    }
    const bhCandidate = chars.join('');
    if (RE_BH_SERIES.test(bhCandidate)) {
      return { candidate: bhCandidate, corrected };
    }
  }

  // Attempt Standard State normalization: SS DD [S...] ####
  const stdChars = text.split('');
  let stdChanged = false;
  for (let i = 0; i < 2; i++) {
    if (TO_LETTER[stdChars[i]]) {
      stdChars[i] = TO_LETTER[stdChars[i]];
      stdChanged = true;
    }
  }
  // Last 4 characters should be digits in standard state registrations
  for (let i = stdChars.length - 4; i < stdChars.length; i++) {
    if (TO_DIGIT[stdChars[i]]) {
      stdChars[i] = TO_DIGIT[stdChars[i]];
      stdChanged = true;
    }
  }
  // Third char is always a digit (first digit of RTO code)
  if (TO_DIGIT[stdChars[2]]) {
    stdChars[2] = TO_DIGIT[stdChars[2]];
    stdChanged = true;
  }

  const stdCandidate = stdChars.join('');
  if (RE_STANDARD_STATE.test(stdCandidate) && INDIAN_STATE_CODES[stdCandidate.slice(0, 2)]) {
    return { candidate: stdCandidate, corrected: stdChanged };
  }

  return { candidate: text, corrected: false };
}

export function formatPlateForDisplay(normalized: string): string {
  if (RE_BH_SERIES.test(normalized)) {
    return `${normalized.slice(0, 2)} BH ${normalized.slice(4, 8)} ${normalized.slice(8)}`;
  }
  const m = normalized.match(/^([A-Z]{2})([0-9]{1,2})([A-Z]{0,3})([0-9]{4})$/);
  if (m) {
    return [m[1], m[2], m[3], m[4]].filter(Boolean).join(' ');
  }
  return normalized;
}

export function validateIndianPlate(
  rawText: string,
  ocrConfidence: number,
  ocrThreshold: number,
  plateColorHint: PlateColorHint = 'unknown',
): PlateValidationResult {
  const notes: string[] = [];
  const cleaned = cleanRawPlateText(rawText);

  if (!cleaned || cleaned.length < 4) {
    return {
      rawText,
      normalizedPlate: cleaned,
      displayPlate: cleaned || 'UNREADABLE',
      plateFormat: 'Unverified',
      stateCode: '',
      stateName: '',
      validationStatus: 'rejected',
      confidenceAdjusted: Math.min(ocrConfidence, 0.25),
      notes: ['Too few alphanumeric characters to form a valid registration number.'],
    };
  }

  const { candidate, corrected } = tryPositionAwareNormalize(cleaned);
  if (corrected) {
    notes.push(`Applied position-aware OCR homoglyph normalization (${cleaned} → ${candidate}).`);
  }

  let plateFormat: PlateFormat = 'Unverified';
  let stateCode = '';
  let stateName = '';
  let confidenceAdjusted = ocrConfidence;
  let patternMatched = false;

  if (RE_BH_SERIES.test(candidate)) {
    plateFormat = 'BH Series';
    stateCode = 'BH';
    stateName = 'Bharat Series (All-India)';
    patternMatched = true;
    notes.push('Matched Bharat (BH) Series format.');
  } else if (RE_TEMPORARY.test(candidate) || plateColorHint === 'red') {
    plateFormat = 'Temporary';
    patternMatched = RE_TEMPORARY.test(candidate);
    notes.push('Detected temporary registration indicator.');
  } else if (RE_DIPLOMATIC.test(candidate) || plateColorHint === 'blue') {
    plateFormat = 'Legacy / Special';
    stateCode = 'DIP';
    stateName = 'Diplomatic / Consular';
    patternMatched = RE_DIPLOMATIC.test(candidate);
    notes.push('Matched diplomatic / special plate format.');
  } else if (RE_DEFENCE.test(candidate)) {
    plateFormat = 'Legacy / Special';
    stateCode = 'DEF';
    stateName = 'Defence Registration';
    patternMatched = true;
    notes.push('Matched Indian Armed Forces registration pattern.');
  } else if (RE_STANDARD_STATE.test(candidate)) {
    const prefix = candidate.slice(0, 2);
    if (INDIAN_STATE_CODES[prefix]) {
      stateCode = prefix;
      stateName = INDIAN_STATE_CODES[prefix];
      patternMatched = true;
      if (plateColorHint === 'yellow') {
        plateFormat = 'Commercial Yellow';
      } else if (plateColorHint === 'green') {
        plateFormat = 'EV Green';
      } else {
        plateFormat = 'Standard State';
      }
      notes.push(`Validated RTO state prefix ${prefix} (${stateName}).`);
    } else {
      plateFormat = 'Legacy / Special';
      confidenceAdjusted = Math.max(0, ocrConfidence - 0.15);
      notes.push(`Syntax matches state format, but prefix "${prefix}" is not a standard RTO code.`);
    }
  } else if (candidate.length >= 6 && candidate.length <= 12 && /[A-Z]/.test(candidate) && /[0-9]/.test(candidate)) {
    // Soft fallback: never blindly drop potential legacy/special plates
    const maybePrefix = candidate.slice(0, 2);
    if (INDIAN_STATE_CODES[maybePrefix]) {
      stateCode = maybePrefix;
      stateName = INDIAN_STATE_CODES[maybePrefix];
    }
    plateFormat = 'Legacy / Special';
    confidenceAdjusted = Math.max(0, ocrConfidence - 0.12);
    notes.push('Does not match standard HSRP regex; retained as Legacy / Special for manual review.');
  } else {
    plateFormat = 'Unverified';
    confidenceAdjusted = Math.max(0, ocrConfidence - 0.35);
    notes.push('Text pattern resembles non-plate noise or severely truncated text.');
  }

  let validationStatus: ValidationStatus;
  if (patternMatched && confidenceAdjusted >= ocrThreshold && candidate.length >= 8) {
    validationStatus = 'verified';
  } else if (plateFormat !== 'Unverified' && ocrConfidence >= Math.max(0.25, ocrThreshold - 0.2)) {
    validationStatus = 'review';
    if (ocrConfidence < ocrThreshold) {
      notes.push(`OCR confidence (${Math.round(ocrConfidence * 100)}%) is below verification threshold (${Math.round(ocrThreshold * 100)}%).`);
    }
  } else {
    validationStatus = 'rejected';
  }

  return {
    rawText,
    normalizedPlate: candidate,
    displayPlate: formatPlateForDisplay(candidate),
    plateFormat,
    stateCode,
    stateName,
    validationStatus,
    confidenceAdjusted: Number(confidenceAdjusted.toFixed(3)),
    notes,
  };
}

export function buildVehicleDocId(normalizedPlate: string, fallbackSeed: string): string {
  const safe = normalizedPlate.replace(/[^A-Z0-9]/g, '');
  if (safe.length >= 6) return `VEH_${safe}`;
  return `TRK_${fallbackSeed.replace(/[^a-zA-Z0-9_-]/g, '')}`;
}
