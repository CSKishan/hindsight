/**
 * The bundled font files, for the export worker: a worker's OffscreenCanvas can't use the page's
 * @font-face rules, so it loads the same files itself (Latin subset, the weights the Studio uses).
 */
import type { ExportFont } from './types.ts';

const files = import.meta.glob(
  '../../node_modules/@fontsource/*/files/*-latin-{400,500,600,700,800,900}-normal.woff2',
  { query: '?url', import: 'default', eager: true },
) as Record<string, string>;

const FAMILIES: Record<string, string> = {
  'dm-sans': 'DM Sans',
  inter: 'Inter',
  montserrat: 'Montserrat',
  'bebas-neue': 'Bebas Neue',
  'archivo-black': 'Archivo Black',
  lora: 'Lora',
  'ibm-plex-mono': 'IBM Plex Mono',
};

export function bundledFontFaces(): ExportFont[] {
  const out: ExportFont[] = [];
  for (const [path, url] of Object.entries(files)) {
    const m = path.match(/@fontsource\/([^/]+)\/files\/.+-latin-(\d+)-normal\.woff2$/);
    const family = m ? FAMILIES[m[1] as string] : undefined;
    if (!m || !family) continue;
    out.push({ family, weight: m[2] as string, source: new URL(url, location.href).href });
  }
  return out;
}
