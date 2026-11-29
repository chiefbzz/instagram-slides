// On-demand Google Fonts. The original fonts load up front from index.html; these
// load only when a story uses one. Kept identical in instagram-slides and davebalter,
// so a font looks the same in the builder, the exported images and the published story.

// Family -> Google Fonts css2 axis spec ('' = the family's single regular style).
// Every weight and italic each family actually ships (checked against Google Fonts 11/29/26).
export const EXTRA_FONTS = {
  'Alegreya': 'ital,wght@0,400..900;1,400..900',
  'Bodoni Moda': 'ital,opsz,wght@0,6..96,400..900;1,6..96,400..900',
  'Bree Serif': '',
  'Caprasimo': '',
  'DM Serif Display': 'ital@0;1',
  'Fraunces': 'ital,opsz,wght@0,9..144,100..900;1,9..144,100..900',
  'Newsreader': 'ital,opsz,wght@0,6..72,200..800;1,6..72,200..800',
  'Shrikhand': '',
  'Special Elite': '',
  'Syne': 'wght@400..800',
  'Unbounded': 'wght@200..900',
};

const cssUrl = (family, extra = '') => {
  const spec = EXTRA_FONTS[family];
  return `https://fonts.googleapis.com/css2?family=${family.replace(/ /g, '+')}${spec ? ':' + spec : ''}${extra}`;
};

// Faces the slides draw with (regular, bold, italic, bold italic, plus the 500/600 end card).
const VARIANTS = ['400', '700', 'italic 400', 'italic 700', '500', '600'];
const SAMPLE = 'AaBbQq0123 “’—…éñ';

const loading = new Map();
const loaded = new Set();

export const isExtraFont = (family) => Object.prototype.hasOwnProperty.call(EXTRA_FONTS, family);

// Resolves once the family's faces are ready to draw (or after 8s, so a slow or
// offline network falls back to the default face instead of hanging an export).
// Fonts that load from index.html or the system resolve straight away.
export function ensureFont(family) {
  if (!family || !isExtraFont(family) || typeof document === 'undefined') return Promise.resolve();
  if (loading.has(family)) return loading.get(family);
  const p = new Promise((resolve) => {
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = cssUrl(family, '&display=swap');
    link.onload = () => {
      Promise.all(VARIANTS.map(v => document.fonts.load(`${v} 40px "${family}"`, SAMPLE).catch(() => [])))
        .then(() => resolve());
    };
    link.onerror = () => resolve();
    document.head.appendChild(link);
    setTimeout(resolve, 8000);
  }).then(() => { loaded.add(family); });
  loading.set(family, p);
  return p;
}

export const isFontReady = (family) => !isExtraFont(family) || loaded.has(family);

// Name previews for a font picker: a few-hundred-byte subset holding just the
// letters of each name, under a separate family so it never stands in for the real font.
export const previewFamily = (family) => (isExtraFont(family) ? `"${family} Preview"` : `"${family}"`);
let previewsLoaded = false;
export function loadFontPreviews() {
  if (previewsLoaded || typeof document === 'undefined') return;
  previewsLoaded = true;
  Object.keys(EXTRA_FONTS).forEach((family) => {
    const url = `https://fonts.googleapis.com/css2?family=${family.replace(/ /g, '+')}&text=${encodeURIComponent(family)}`;
    fetch(url).then(r => (r.ok ? r.text() : '')).then((css) => {
      if (!css) return;
      const style = document.createElement('style');
      style.textContent = css.replace(/font-family:\s*'[^']+'/g, `font-family: '${family} Preview'`);
      document.head.appendChild(style);
    }).catch(() => {});
  });
}
