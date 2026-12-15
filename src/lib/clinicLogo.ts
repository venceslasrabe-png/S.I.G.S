const MAX_RAW_FILE_BYTES = 5 * 1024 * 1024;
const MAX_DATA_URL_LENGTH = 115_000;
const ALLOWED_MIME_TYPES = new Set([
  'image/png',
  'image/jpeg',
  'image/jpg',
  'image/webp',
  'image/svg+xml',
]);

export function isValidClinicLogoDataUrl(value: string): boolean {
  if (!value) return true;
  if (value.length > 120_000) return false;
  return (
    value.startsWith('data:image/png;base64,') ||
    value.startsWith('data:image/jpeg;base64,')
  );
}

function loadImageFromFile(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(objectUrl);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error('Impossible de lire ce fichier image.'));
    };
    img.src = objectUrl;
  });
}

function renderToDataUrl(
  img: HTMLImageElement,
  maxSide: number,
  format: 'image/png' | 'image/jpeg',
  quality?: number,
): string {
  const naturalW = img.naturalWidth || maxSide;
  const naturalH = img.naturalHeight || maxSide;
  const ratio = Math.min(1, maxSide / Math.max(naturalW, naturalH));
  const width = Math.max(1, Math.round(naturalW * ratio));
  const height = Math.max(1, Math.round(naturalH * ratio));

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Traitement graphique indisponible dans ce navigateur.');
  }

  if (format === 'image/jpeg') {
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, width, height);
  }
  ctx.drawImage(img, 0, 0, width, height);
  return canvas.toDataURL(format, quality);
}

/**
 * Redimensionne et compresse le logo importé pour garantir sa compatibilité
 * avec Firestore (< 120 Ko) et avec l'export PDF (PNG/JPEG).
 */
export async function processClinicLogoFile(file: File): Promise<string> {
  if (!ALLOWED_MIME_TYPES.has(file.type)) {
    throw new Error('Format non supporté. Utilisez un fichier PNG, JPG, WebP ou SVG.');
  }
  if (file.size > MAX_RAW_FILE_BYTES) {
    throw new Error('Le fichier est trop volumineux (5 Mo maximum avant compression).');
  }

  const img = await loadImageFromFile(file);
  if (!img.naturalWidth || !img.naturalHeight) {
    throw new Error('Image invalide ou dimensions nulles.');
  }

  // 1. Tenter PNG (conserve la transparence si logo léger)
  const pngCandidate = renderToDataUrl(img, 220, 'image/png');
  if (pngCandidate.length <= MAX_DATA_URL_LENGTH && isValidClinicLogoDataUrl(pngCandidate)) {
    return pngCandidate;
  }

  // 2. Sinon compresser en JPEG haute qualité puis paliers décroissants
  const attempts: Array<{ size: number; quality: number }> = [
    { size: 220, quality: 0.88 },
    { size: 220, quality: 0.76 },
    { size: 180, quality: 0.74 },
    { size: 150, quality: 0.65 },
    { size: 120, quality: 0.58 },
  ];

  for (const attempt of attempts) {
    const jpegCandidate = renderToDataUrl(img, attempt.size, 'image/jpeg', attempt.quality);
    if (jpegCandidate.length <= MAX_DATA_URL_LENGTH && isValidClinicLogoDataUrl(jpegCandidate)) {
      return jpegCandidate;
    }
  }

  throw new Error(
    'Ce logo reste trop lourd après compression. Choisissez une image plus simple ou plus petite.',
  );
}

export function isValidDoctorPhotoDataUrl(value: string): boolean {
  return isValidClinicLogoDataUrl(value);
}

function renderSquarePortraitDataUrl(
  img: HTMLImageElement,
  side: number,
  quality: number,
): string {
  const naturalW = img.naturalWidth || side;
  const naturalH = img.naturalHeight || side;
  const cropSize = Math.min(naturalW, naturalH);
  const sx = Math.max(0, Math.floor((naturalW - cropSize) / 2));
  const sy = Math.max(0, Math.floor((naturalH - cropSize) / 2));

  const canvas = document.createElement('canvas');
  canvas.width = side;
  canvas.height = side;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Traitement graphique indisponible dans ce navigateur.');
  }

  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, side, side);
  ctx.drawImage(img, sx, sy, cropSize, cropSize, 0, 0, side, side);
  return canvas.toDataURL('image/jpeg', quality);
}

/**
 * Recadre au format portrait carré et compresse la photo de profil médecin
 * pour respecter la limite Firestore (< 120 Ko).
 */
export async function processDoctorPhotoFile(file: File): Promise<string> {
  if (!ALLOWED_MIME_TYPES.has(file.type)) {
    throw new Error('Format non supporté. Utilisez un fichier PNG, JPG, WebP ou SVG.');
  }
  if (file.size > MAX_RAW_FILE_BYTES) {
    throw new Error('La photo est trop volumineuse (5 Mo maximum avant compression).');
  }

  const img = await loadImageFromFile(file);
  if (!img.naturalWidth || !img.naturalHeight) {
    throw new Error('Image invalide ou dimensions nulles.');
  }

  const attempts: Array<{ size: number; quality: number }> = [
    { size: 280, quality: 0.88 },
    { size: 240, quality: 0.82 },
    { size: 220, quality: 0.76 },
    { size: 180, quality: 0.7 },
    { size: 140, quality: 0.62 },
  ];

  for (const attempt of attempts) {
    const candidate = renderSquarePortraitDataUrl(img, attempt.size, attempt.quality);
    if (candidate.length <= MAX_DATA_URL_LENGTH && isValidDoctorPhotoDataUrl(candidate)) {
      return candidate;
    }
  }

  throw new Error(
    'Cette photo reste trop lourde après compression. Choisissez une image plus légère.',
  );
}

