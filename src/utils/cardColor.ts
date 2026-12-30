export interface CardPalette {
  bg: string;
  isLight: boolean;
}

// Curated fallback palette matching the reference card aesthetic
const FALLBACK_PALETTES: CardPalette[] = [
  { bg: '#6b1839', isLight: false }, // deep burgundy
  { bg: '#5d3587', isLight: false }, // rich violet
  { bg: '#e6dfd8', isLight: true },  // warm cream
  { bg: '#161618', isLight: false }, // charcoal black
  { bg: '#eb5e82', isLight: true },  // coral pink
  { bg: '#c93b14', isLight: false }, // burnt orange
  { bg: '#2f3133', isLight: false }, // slate grey
  { bg: '#385156', isLight: false }, // muted teal
];

const colorCache = new Map<string, CardPalette>();

export const cachedPalette = (url:string) => colorCache.get(url);

export function getFallbackPalette(seed: string): CardPalette {
  let hash = 0;
  for (let i = 0; i < seed.length; i++) {
    hash = (hash * 31 + seed.charCodeAt(i)) | 0;
  }
  return FALLBACK_PALETTES[Math.abs(hash) % FALLBACK_PALETTES.length];
}

export function extractCardPalette(imageUrl: string, fallbackSeed: string): Promise<CardPalette> {
  const cached = colorCache.get(imageUrl);
  if (cached) return Promise.resolve(cached);

  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.src = imageUrl;

    img.onload = () => {
      try {
        const canvas = document.createElement('canvas');
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        if (!ctx) {
          resolve(getFallbackPalette(fallbackSeed));
          return;
        }

        // Tiny 16x16 sample for near-zero CPU cost
        canvas.width = 16;
        canvas.height = 16;
        ctx.drawImage(img, 0, 0, 16, 16);
        const data = ctx.getImageData(0, 0, 16, 16).data;

        let rSum = 0;
        let gSum = 0;
        let bSum = 0;
        let count = 0;

        for (let i = 0; i < data.length; i += 4) {
          if (data[i + 3] < 128) continue;
          rSum += data[i];
          gSum += data[i + 1];
          bSum += data[i + 2];
          count++;
        }

        if (count === 0) {
          resolve(getFallbackPalette(fallbackSeed));
          return;
        }

        const r = Math.round(rSum / count);
        const g = Math.round(gSum / count);
        const b = Math.round(bSum / count);
        const luminance = 0.299 * r + 0.587 * g + 0.114 * b;

        const palette: CardPalette = {
          bg: `rgb(${r}, ${g}, ${b})`,
          isLight: luminance > 155,
        };
        colorCache.set(imageUrl, palette);
        if (colorCache.size>512) colorCache.delete(colorCache.keys().next().value!);
        resolve(palette);
      } catch {
        resolve(getFallbackPalette(fallbackSeed));
      }
    };

    img.onerror = () => resolve(getFallbackPalette(fallbackSeed));
  });
}
