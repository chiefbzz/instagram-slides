import React, { useState, useRef, useEffect, useCallback } from 'react';
import { Textarea } from '@/components/ui/textarea';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Maximize2, Download, Plus, X, FileText, Linkedin, Send, Loader2, Copy, Check, ArrowUpRight, PenLine } from 'lucide-react';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { jsPDF } from 'jspdf';
import FontPicker from '@/components/FontPicker';
import { ensureFont, isFontReady } from '@/lib/fonts';

const DEFAULT_ESSAY = '';

// The example a curious writer sees first — one of Dave's own pieces, so the demo
// also doubles as a taste of his writing. Exercises ///, {l}/{s}/{x} sizing, and ^^^ spacing.
const SAMPLE_ESSAY = `{l}I bag groceries with geometric precision, like one might build a Tetris tower.
I’m not bragging or anything, but you should also know I’m excellent at using the self‑checkout scanner.
///
{l}While I recognize you struggle to straighten the crumpled barcode on the rotisserie chicken, I’ve got a secret technique I can’t tell you about.
By the way, if you search the onion category, choose Vidalia, and override to enter by weight, there’s a Konami code that will spit out skee‑ball tickets and a free banana.
///
{l}Do I double‑bag? Of course I double‑bag. In double time. All while you’re still cramming that second bag into the first, tearing holes like a monkey pulling the lid off a tin of nicotine pouches.
^^^
^^^
^^^
{s}Footnote: why in tarnation would you give monkeys nicotine in the first place?
///
{l}Do eggs go in first? Of course not, you assalope. Cans, set up like soldiers readying for battle. Then boxes of Cheez‑It (no, it’s singular—go ahead, look it up in Claude. I’ll wait).
<waits, checks watch for daily step count, readies to brag>
///
{l}What’s that? Yes, of course I put produce in a separate bag. Which I happen to line with frozen burritos, a shortstop’s base check to cool my celery stalks.
What’s that mean?
You do like basketball, right?
///
While we’re at it, you should know that when I lace my shoes, they always come out perfectly even. I took lessons from the Lace‑King of Winooski, who doesn’t accept just anyone, and who only answers to a special knock at his studio, which happens to be located in a janitor’s closet inside a fro‑yo shop - an excellent choice because it’s low‑key, and you wouldn’t know about it anyway if I didn’t tell you.
///
{l}Anyhoo, no flex, but my credit‑card tap‑to‑tip time is at least 0.8 seconds faster than yours.
That’s because I’m dialed-in and don’t just wave my card around the reader willy‑nilly. <watches as you tap another patron’s leg with your medical marijuana card>
My technique includes a micro‑flip of my wrist, lower left, soft, like I’m washing the undercarriage of a baby with a bamboo hand cloth.
///
{l}Speaking of tips, when I dine out I stare‑tip: straight into the server’s corneas, doing long division, silently sliding decimal points until I land on 20% without so much as blinking. And when I finally do blink, it’s in Morse, alerting them: Dover Sole. From a trawler. North Pacific. If they blink back, I add 5%
///
{x}Tipping, by the way, should be a surprise. Keep them guessing: higher, sometimes, because I’m generous and considerate; lower, more often than not, because you have to earn it, you sesquipedalianist.
///
I’m no expert, but I am excellent at cardboard box mutilation.
My X‑Acto blade is from Brazil, sharpened each evening at dusk, the preferred sharpening hour of serious sharpeners. And I’m ambidextrous, so I can open recycling bags with any appendage, arranging statistically sound cardboard trapezoids with surgical precision. Some say it might be ESP or something, but I’m no witch, please.
///
{l}I know I come off as humble, but I should let you know I can peel stickers off their backing with one finger. And I can hang pictures on the wall without measuring, just by using my keen sense of eyeballery (yes, even a diptych - which also tells you I'm real good at spelling).
///
{l}All of this to say, I’ve got no honorary degree from anywhere, nor an IQ test that says I’m not a Mensa.
{l}And while some people cure diseases, others build bridges, and a few speak six languages, well - so what?
///
Because while you excel at gardening and math and public speaking, I possess elite abilities in everyday fields nobody tracks - and, if we're being honest about the numbers, it's really the sport of everyday life that might be the true measure of a man.
(or woman, because I'm also trained to understand gender, even if I can admit I'm no psychometrician.)
^^^
{s}Dave Balter, June 2026`;

const WRITING = {
  substack: 'https://drclot.substack.com/welcome',
  medium: 'https://medium.com/@davebalter',
  instagram: 'https://www.instagram.com/baltererer/',
};

// davebalter.com browse categories (suggestions; free text is allowed for new ones).
// Keep to 8 max — the homepage shows at most 8 category chips.
const CATEGORIES = ['Work & Money', 'Vices', 'Music', 'Love & Family', 'Everyday Life', 'Grief & Loss', 'Writing', 'Identity & Belonging'];

// One-record IndexedDB store for the autosaved draft. Every failure resolves quietly:
// a private window or blocked storage just means no autosave, never a broken tool.
function draftStore(op, value) {
  return new Promise(resolve => {
    try {
      const open = indexedDB.open('storyshelf', 1);
      open.onupgradeneeded = () => open.result.createObjectStore('drafts');
      open.onerror = () => resolve(null);
      open.onsuccess = () => {
        const db = open.result;
        const tx = db.transaction('drafts', op === 'get' ? 'readonly' : 'readwrite');
        const store = tx.objectStore('drafts');
        // Each story gets its own slot, so two windows on two stories can't overwrite each
        // other; 'current' only records which story was saved last, for the restore.
        let req;
        if (op === 'get') {
          const ptr = store.get('current');
          ptr.onerror = () => resolve(null);
          ptr.onsuccess = () => {
            const v = ptr.result;
            if (!v || typeof v !== 'string') { resolve(v || null); return; } // older single-slot draft
            const r = store.get(v);
            r.onsuccess = () => resolve(r.result || null);
            r.onerror = () => resolve(null);
          };
          return;
        }
        if (op === 'put') {
          const key = 'story:' + (value.key || 'untitled');
          store.put(value, key);
          req = store.put(key, 'current');
        } else {
          req = store.delete('current');
        }
        req.onsuccess = () => resolve(true);
        req.onerror = () => resolve(null);
      };
    } catch { resolve(null); }
  });
}

// Every story gets a permanent catalog id when it's started here, written as `id:` in its
// essay.md. Publishing refuses to overwrite a slug whose essay.md carries a different id.
const ID_ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789'; // same as davebalter/scripts/catalog.mjs
function newStoryId() {
  const b = new Uint8Array(8);
  crypto.getRandomValues(b);
  return Array.from(b, x => ID_ALPHABET[x % ID_ALPHABET.length]).join('');
}

// Share of the loaded story's words still in the text (0..1). A loaded story rewritten into
// a different one would otherwise publish over the original's slug and folder.
function wordsKept(base, now) {
  const words = t => new Set((t || '').toLowerCase().replace(/\{[^}]*\}|[*~>^\/]/g, ' ').match(/[a-z']{4,}/g) || []);
  const a = words(base), b = words(now);
  if (!a.size) return 1;
  let n = 0; a.forEach(w => { if (b.has(w)) n++; });
  return n / a.size;
}

// Things worth a second look before a story goes to the site and on to Substack,
// Buttondown and LinkedIn. Flags only — the writer's text is never changed.
function prepublishChecks({ essay, pieceTitle, publishDate, publishCategory }) {
  const issues = [];
  const slides = essay.split('///').map(s => s.trim()).filter(Boolean);
  slides.forEach((slide, i) => {
    const text = slide
      .replace(/\{[slxc]\}|\{#[0-9a-fA-F]{3,6}\}|\{\/\}|\^\^\^/g, '')
      .replace(/https?:\/\/\S+|\S+\.(com|org|net|io|co|vc|ai|app)\b\S*/gi, ' ');
    // punctuation with a letter straight after it: "Warehouse,because", "end.Then"
    const re = /([A-Za-z][,;:!?])([A-Za-z])|([a-z]\.)([A-Z][a-z])/g;
    let m;
    while ((m = re.exec(text))) {
      const at = m.index;
      const snip = text.slice(Math.max(0, at - 18), at + 22).replace(/\s+/g, ' ').trim();
      if (/\b(e\.g|i\.e|a\.m|p\.m|U\.S)\b/i.test(snip)) continue;
      issues.push(`Slide ${i + 1}: no space after punctuation — “…${snip}…”`);
    }
    // Emphasis is parsed line by line on the site, so pair the marks per line. A * between
    // two letters ("sh*t") is a censor mark, not italics — but the site will still read it
    // as italics, so say what to use instead. Colors need no partner: they end with the line.
    slide.split('\n').forEach(line => {
      const bold = (line.match(/\*\*/g) || []).length;
      const rest = line.replace(/\*\*/g, '');
      const censor = /[A-Za-z]\*[A-Za-z]/.test(rest);
      const ital = (rest.replace(/[A-Za-z]\*[A-Za-z]/g, 'xx').match(/\*/g) || []).length;
      const snip = line.replace(/\{[^}]*\}/g, '').trim().slice(0, 40);
      if (bold % 2) issues.push(`Slide ${i + 1}: a ** (bold) mark has no partner — “${snip}…”`);
      if (ital % 2) issues.push(`Slide ${i + 1}: a * (italic) mark has no partner — “${snip}…”`);
      if (censor) issues.push(`Slide ${i + 1}: a * inside a word will turn the rest of the line italic — use ∗ instead`);
    });
  });
  if (!pieceTitle.trim()) issues.push('No Piece Title yet');
  if (!publishCategory.trim()) issues.push('No Category yet');
  if (publishDate) {
    const d = new Date(publishDate + 'T12:00:00');
    if (d.getDay() !== 2) issues.push(`Publish date ${publishDate} is a ${d.toLocaleDateString('en-US', { weekday: 'long' })}, not a Tuesday`);
  }
  return issues;
}

// Hand-picked "gateway" pieces — the front doors shown to new tool users.
// The thank-you card rotates through these on each visit.
// Hooks are starting points — tighten them in your own voice anytime.
const FEATURED = [
  { title: 'The Pool Guy', hook: 'He came to clean the pool. He stayed to rearrange my life.', url: 'https://davebalter.com/essay/the-pool-guy' },
  { title: 'The Hand', hook: 'The smallest gesture, and everything it was quietly holding.', url: 'https://davebalter.com/essay/the-hand' },
  { title: 'Jew to Jew', hook: 'On belonging, discomfort, and the things we only say to our own.', url: 'https://davebalter.com/essay/jew-to-jew' },
  { title: 'The Impossible Why', hook: 'my friend blair died at 47...', url: 'https://davebalter.com/essay/the-impossible-why' },
];

export default function InstagramSlides() {
  const isWatermarkRoute = window.location.pathname === '/watermark';
  const [showWatermark, setShowWatermark] = useState(isWatermarkRoute);
  const [showPageNumbers, setShowPageNumbers] = useState(true);
  const [madeWithSlides, setMadeWithSlides] = useState({});
  const [totalPagesOverride, setTotalPagesOverride] = useState(null);
  const [styles, setStyles] = useState({
    colors: {
      gradientStart: '#1A1A2E',
      gradientMiddle: '#1A1A2E',
      gradientEnd: '#1A1A2E',
      text: '#E8E8E8'
    },
    fontFamily: 'Courier New',
    fontSize: {
      title: 56,
      normal: 40,
      bullet: 32
    },
    slideSpecific: {}
  });

  const [pieceTitle, setPieceTitle] = useState('');
  const [essay, setEssay] = useState(DEFAULT_ESSAY);
  const [slides, setSlides] = useState([]);
  const [slideImages, setSlideImages] = useState([]);
  const [insertedImages, setInsertedImages] = useState({});
  const [preview, setPreview] = useState({ show: false, image: '' });
  const [linkedin, setLinkedin] = useState({ token: null, name: '', sub: '' });
  const [linkedinPost, setLinkedinPost] = useState('');
  const [linkedinStatus, setLinkedinStatus] = useState(''); // '', 'posting', 'success', 'error'
  const [showLinkedinSection, setShowLinkedinSection] = useState(false);
  const [generatedPrompt, setGeneratedPrompt] = useState('');
  const [promptCopied, setPromptCopied] = useState(false);
  const [showPlainText, setShowPlainText] = useState(false);
  const [plainTextCopied, setPlainTextCopied] = useState(false);
  const [substackCopied, setSubstackCopied] = useState(''); // '', a success/warning note, or 'error: ...'
  const [showThanks, setShowThanks] = useState(false);
  const [featured] = useState(() => FEATURED[Math.floor(Math.random() * FEATURED.length)]);
  const [publishPass, setPublishPass] = useState(() => (typeof localStorage !== 'undefined' && localStorage.getItem('davebalter_pass')) || '');
  const [publishUnlocked, setPublishUnlocked] = useState(() => typeof localStorage !== 'undefined' && !!localStorage.getItem('davebalter_pass'));
  const [publishDate, setPublishDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [publishEngagement, setPublishEngagement] = useState('');
  const [publishCategory, setPublishCategory] = useState('');
  const [publishStatus, setPublishStatus] = useState(''); // '', 'publishing', 'success', or 'error: ...'
  const [publishUrl, setPublishUrl] = useState('');
  const [publishSlug, setPublishSlug] = useState(''); // set when editing an imported story, so re-publish overwrites it
  const [importSlug, setImportSlug] = useState('');
  const [importStatus, setImportStatus] = useState(''); // '', 'loading', 'loaded', or 'error: ...'
  const [suggestedPalettes, setSuggestedPalettes] = useState([]);
  const [paletteStatus, setPaletteStatus] = useState(''); // '', 'loading', or 'error: ...'
  const [linkedinCopied, setLinkedinCopied] = useState('');
  const [prepubIssues, setPrepubIssues] = useState(null); // null = not checked; [] = clean; [...] = shown before publishing
  const [posts, setPosts] = useState(null);             // drafted post copy from /api/posts
  const [postsStatus, setPostsStatus] = useState('');   // '', 'loading', or 'error: ...'
  const [postCopied, setPostCopied] = useState('');
  const [draftRestored, setDraftRestored] = useState(''); // '' or when the restored draft was saved
  const draftReady = useRef(false); // no saving until the saved draft has been read back
  // Archive: the unpublished slide-stories on Dave's Mac, served by scripts/archive-bridge.py
  // in the davebalter repo. Only reachable from his own machine, only when it's running.
  const [storyFolder, setStoryFolder] = useState('');   // archive folder this story came from (written as `folder:`)
  const [storyId, setStoryId] = useState(newStoryId);   // permanent catalog id (written as `id:`)
  const [baseText, setBaseText] = useState('');         // text as loaded (archive/import), to spot a rewrite into another story
  const [archiveQueue, setArchiveQueue] = useState(null); // null = bridge not reached
  const [archiveShowAll, setArchiveShowAll] = useState(false);
  const [archiveStory, setArchiveStory] = useState(null); // the loaded story's originals + photos
  const [archiveStatus, setArchiveStatus] = useState('');
  const [archiveStyleStatus, setArchiveStyleStatus] = useState(''); // font/styling match for a loaded archive story
  const [photoSpot, setPhotoSpot] = useState({});         // photo file -> "after slide" input
  // Catalog: every story across the site, Substack and the archive (from the bridge's /catalog)
  const [catalogOpen, setCatalogOpen] = useState(false);
  const [catalog, setCatalog] = useState(null);
  const [catalogStatus, setCatalogStatus] = useState('');
  const [catalogFilter, setCatalogFilter] = useState('all');
  const [catalogSearch, setCatalogSearch] = useState('');

  // --- Autosave ---------------------------------------------------------------
  // A story lived only in the open tab; a closed tab or a refresh lost it. The draft
  // (text, title, style, photos, publish fields) is kept in IndexedDB, which has room
  // for photos where localStorage does not, and restored when the tool reopens.
  useEffect(() => {
    let cancelled = false;
    draftStore('get').then(d => {
      if (cancelled) return;
      if (d && (d.essay || '').trim() && !(essay || '').trim()) {
        setPieceTitle(d.pieceTitle || '');
        setEssay(d.essay);
        if (d.styles) setStyles(d.styles);
        if (d.insertedImages) setInsertedImages(d.insertedImages);
        if (d.publishDate) setPublishDate(d.publishDate);
        setPublishCategory(d.publishCategory || '');
        setPublishEngagement(d.publishEngagement || '');
        setPublishSlug(d.publishSlug || '');
        setStoryFolder(d.storyFolder || '');
        setStoryId(d.storyId || newStoryId());
        setBaseText(d.baseText || '');
        setDraftRestored(d.savedAt || 'earlier');
      }
    }).finally(() => { draftReady.current = true; });
    return () => { cancelled = true; };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!draftReady.current) return;
    const t = setTimeout(() => {
      if (!essay.trim() && !pieceTitle.trim()) { draftStore('del'); return; }
      draftStore('put', { key: storyId, storyId, baseText, pieceTitle, essay, styles, insertedImages, publishDate, publishCategory,
                          publishEngagement, publishSlug, storyFolder, savedAt: new Date().toLocaleString() });
    }, 800);
    return () => clearTimeout(t);
  }, [storyId, baseText, pieceTitle, essay, styles, insertedImages, publishDate, publishCategory, publishEngagement, publishSlug, storyFolder]);

  // --- Archive ----------------------------------------------------------------
  const BRIDGE = 'http://127.0.0.1:4178';
  const fetchArchiveQueue = useCallback(async () => {
    try {
      const r = await fetch(`${BRIDGE}/queue`);
      const d = await r.json();
      setArchiveQueue(d.ok ? d.queue : null);
    } catch { setArchiveQueue(null); } // bridge not running: the section simply doesn't show
  }, []);
  useEffect(() => { if (publishUnlocked) fetchArchiveQueue(); }, [publishUnlocked, fetchArchiveQueue]);

  const loadArchiveStory = async (folder) => {
    setArchiveStatus(`loading ${folder}…`);
    try {
      const d = await (await fetch(`${BRIDGE}/story?folder=${encodeURIComponent(folder)}`)).json();
      if (!d.ok) { setArchiveStatus('error: ' + d.error); return; }
      const s = d.story;
      setPieceTitle(s.substack || s.title || '');
      setEssay(s.text);
      setSlides(s.text.split('///').map(x => x.trim()).filter(Boolean));
      setPublishDate(s.date && s.date >= '2024-12-01' ? s.date : new Date().toISOString().slice(0, 10));
      setPublishCategory(''); setPublishEngagement(''); setPublishStatus('');
      setStoryFolder(s.folder);
      // Already published from this folder: keep that story's id and slug, so a publish updates it.
      setStoryId(s.id || newStoryId());
      setPublishSlug(s.id && s.publishedSlug ? s.publishedSlug : '');
      setBaseText(s.text);
      setInsertedImages({});
      setPhotoSpot({});
      setPrepubIssues(null); setPosts(null); setDraftRestored('');
      if (s.palette) setStyles(prev => ({ ...prev, colors: {
        gradientStart: tripleToHex(s.palette.top), gradientMiddle: tripleToHex(s.palette.mid),
        gradientEnd: tripleToHex(s.palette.bot), text: tripleToHex(s.palette.ink) }, slideSpecific: {} }));
      setArchiveStory(s);
      matchArchiveStyle(s);
      setArchiveStatus(s.desktopReadable ? '' : 'error: the Desktop folder isn’t readable right now (macOS permission) — text loaded, no images');
    } catch (err) { setArchiveStatus('error: ' + err.message); }
  };

  // Claude reads the original slide images and returns the closest font plus the phrases that
  // were italic, bold, colored or indented. Markup is added only around phrases found
  // word-for-word in the draft; the words themselves are never changed.
  const matchArchiveStyle = async (s) => {
    const originals = (s.slides || []).filter(x => !x.alt && x.img).map(x => x.img);
    if (!originals.length) { setArchiveStyleStatus(''); return; }
    if (!publishPass) { setArchiveStyleStatus('Unlock publishing to match the font and styling from your original slides.'); return; }
    setArchiveStyleStatus('Matching font and styling to your original slides…');
    const segs = s.text.split('///');
    const idx = segs.map((x, i) => (x.trim() ? i : -1)).filter(i => i >= 0); // slide n → raw segment
    try {
      const res = await fetch('/api/match-style', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ passphrase: publishPass, slides: originals, texts: idx.map(i => segs[i].trim()), fonts }),
      });
      const d = await res.json();
      if (!d.success) { setArchiveStyleStatus('Couldn’t match the styling: ' + (d.error || 'unknown error')); return; }
      let placed = 0, skipped = 0;
      for (const sp of d.spans || []) {
        const i = idx[sp.slide - 1];
        const t = (sp.text || '').trim();
        if (i === undefined || !t || /[*{}~]/.test(t) || !segs[i].includes(t)) { skipped++; continue; }
        let w = sp.bold ? `**${t}**` : sp.italic ? `*${t}*` : t;
        if (/^#[0-9a-fA-F]{6}$/.test(sp.color || '')) w = `{${sp.color.toUpperCase()}}${w}{/}`;
        if (w === t) { skipped++; continue; }
        segs[i] = segs[i].replace(t, w);
        placed++;
      }
      let indented = 0;
      for (const ind of d.indents || []) {
        const i = idx[ind.slide - 1];
        const start = (ind.lineStart || '').trim();
        if (i === undefined || !start) continue;
        const lines = segs[i].split('\n');
        const li = lines.findIndex(l => !l.startsWith('>') && l.replace(/^[*{]+(#[0-9a-fA-F]{6}\})?\**/, '').startsWith(start));
        if (li < 0) continue;
        lines[li] = '>'.repeat(Math.min(Math.max(ind.level || 1, 1), 3)) + lines[li];
        segs[i] = lines.join('\n');
        indented++;
      }
      const text = segs.join('///');
      setEssay(text);
      setSlides(text.split('///').map(x => x.trim()).filter(Boolean));
      if (d.font) setStyles(prev => ({ ...prev, fontFamily: d.font }));
      setArchiveStyleStatus(`Matched to your originals: ${d.font || 'font unchanged'}, ${placed} styled phrase${placed === 1 ? '' : 's'}, ${indented} indented line${indented === 1 ? '' : 's'}`
        + (skipped ? ` (${skipped} skipped: not found word-for-word)` : '') + '. Your words are unchanged. Check it against the originals below.');
    } catch (err) { setArchiveStyleStatus('Couldn’t match the styling: ' + err.message); }
  };

  const openCatalog = async () => {
    setCatalogOpen(true);
    setCatalogStatus('loading');
    try {
      const d = await (await fetch(`${BRIDGE}/catalog`)).json();
      if (!d.ok) { setCatalogStatus('error: ' + d.error); return; }
      setCatalog(d); setCatalogStatus('');
    } catch (err) { setCatalogStatus('error: the archive bridge isn’t answering (' + err.message + ')'); }
  };

  // What each row still needs. Site stories should be on Substack with a tag that matches
  // their category; Substack-only and archive stories still need the site.
  const catalogFlags = (r) => {
    const f = [];
    if (r.site && !r.substack) f.push(r.site === 'scheduled' ? 'Substack at publish' : 'not on Substack');
    if (!r.site) f.push(r.substackOnly ? '' : r.queued ? 'in the archive queue' : 'not on the site');
    if (r.site && r.substack && r.category && !r.tags.includes(r.category)) f.push('tag ≠ category');
    if (r.site && !r.category) f.push('no category');
    return f;
  };
  const catalogRows = () => {
    if (!catalog) return [];
    const q = catalogSearch.trim().toLowerCase();
    return catalog.rows.filter(r => {
      if (q && !`${r.title} ${r.substack || ''} ${r.folder || ''}`.toLowerCase().includes(q)) return false;
      if (catalogFilter === 'nosub') return r.site && !r.substack;
      if (catalogFilter === 'nosite') return !r.site && !r.substackOnly && !r.later;
      if (catalogFilter === 'later') return !!r.later;
      if (catalogFilter === 'tag') return r.site && ((r.substack && r.category && !r.tags.includes(r.category)) || !r.category);
      if (catalogFilter === 'scheduled') return r.site === 'scheduled';
      return true;
    });
  };

  const placeArchivePhoto = (photo) => {
    const n = parseInt(photoSpot[photo.file], 10);
    if (Number.isNaN(n) || n < 0) return;
    setInsertedImages(prev => ({ ...prev, [n]: [...(prev[n] || []), photo.img] }));
    setPhotoSpot(prev => ({ ...prev, [photo.file]: '' }));
  };

  // A story's identity (catalog id, archive folder, published slug) belongs to that one story.
  // Anything that starts a different story drops it and mints a new id, so a new piece never
  // publishes as an old one.
  const forgetStory = () => {
    setStoryId(newStoryId()); setBaseText('');
    setStoryFolder(''); setPublishSlug(''); setArchiveStory(null);
    setPublishStatus(''); setPublishUrl(''); setImportStatus('');
  };
  const startFresh = () => {
    forgetStory();
    draftStore('del');
    setPieceTitle(''); setEssay(''); setSlides([]); setInsertedImages({});
    setPublishCategory(''); setPublishEngagement('');
    setPrepubIssues(null); setPosts(null); setDraftRestored('');
  };
  const canvasRef = useRef(null);
  const fileInputRefs = useRef({});

  const hexToRgb = (hex) => {
    const r = parseInt(hex.slice(1, 3), 16);
    const g = parseInt(hex.slice(3, 5), 16);
    const b = parseInt(hex.slice(5, 7), 16);
    return `rgb(${r}, ${g}, ${b})`;
  };

  const rgbToHex = (rgbStr) => {
    const match = rgbStr.match(/rgb\((\d+),\s*(\d+),\s*(\d+)\)/);
    if (!match) return null;
    const r = parseInt(match[1]).toString(16).padStart(2, '0');
    const g = parseInt(match[2]).toString(16).padStart(2, '0');
    const b = parseInt(match[3]).toString(16).padStart(2, '0');
    return `#${r}${g}${b}`;
  };

  const hexToHsl = (hex) => {
    const r = parseInt(hex.slice(1, 3), 16) / 255;
    const g = parseInt(hex.slice(3, 5), 16) / 255;
    const b = parseInt(hex.slice(5, 7), 16) / 255;
    const max = Math.max(r, g, b), min = Math.min(r, g, b);
    let h = 0, s = 0;
    const l = (max + min) / 2;
    const d = max - min;
    if (d !== 0) {
      s = d / (1 - Math.abs(2 * l - 1));
      switch (max) {
        case r: h = ((g - b) / d) % 6; break;
        case g: h = (b - r) / d + 2; break;
        default: h = (r - g) / d + 4;
      }
      h *= 60;
      if (h < 0) h += 360;
    }
    return [h, s, l];
  };

  const hslToHex = (h, s, l) => {
    const c = (1 - Math.abs(2 * l - 1)) * s;
    const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
    const m = l - c / 2;
    let [r, g, b] = h < 60 ? [c, x, 0] : h < 120 ? [x, c, 0] : h < 180 ? [0, c, x] : h < 240 ? [0, x, c] : h < 300 ? [x, 0, c] : [c, 0, x];
    const clamp255 = (v) => Math.min(255, Math.max(0, Math.round((v + m) * 255)));
    return '#' + [r, g, b].map(v => clamp255(v).toString(16).padStart(2, '0')).join('');
  };

  // Text is light or dark decides whether the background gets brighter or darker
  // toward the middle/bottom — keeps the gradient reading as intentional, not random.
  const isLightColor = (hex) => {
    const r = parseInt(hex.slice(1, 3), 16);
    const g = parseInt(hex.slice(3, 5), 16);
    const b = parseInt(hex.slice(5, 7), 16);
    // Perceived luminance (ITU-R BT.601)
    return (r * 299 + g * 587 + b * 114) / 1000 > 150;
  };

  // baseColor = top of the gradient; middle/bottom shift lighter (dark text) or
  // darker (light text) so the background keeps working with the chosen text color.
  // Steps are a fraction of the remaining room toward the target extreme, not a
  // fixed lightness delta — a fixed delta collapses middle/end to the same value
  // when the base is already near black or white (nowhere left for +/-8% to go).
  const derivePalette = (baseColor, textColor) => {
    const [h, s, l] = hexToHsl(baseColor);
    const lighten = !isLightColor(textColor); // dark text -> lighten; light text -> darken
    const target = lighten ? 0.95 : 0.05;
    const room = target - l;
    return {
      gradientStart: baseColor,
      gradientMiddle: hslToHex(h, s, l + room * 0.45),
      gradientEnd: hslToHex(h, s, l + room * 0.85),
      text: textColor,
    };
  };

  const restoreSettings = (input) => {
    const fontMatch = input.match(/Font:\s*([^|]+?)(?:\s{2}|\s*Top:)/);
    const topMatch = input.match(/Top:\s*(rgb\(\d+,\s*\d+,\s*\d+\))/);
    const midMatch = input.match(/Mid:\s*(rgb\(\d+,\s*\d+,\s*\d+\))/);
    const botMatch = input.match(/Bot:\s*(rgb\(\d+,\s*\d+,\s*\d+\))/);
    const textMatch = input.match(/Text:\s*(rgb\(\d+,\s*\d+,\s*\d+\))/);

    if (topMatch && midMatch && botMatch && textMatch) {
      setStyles(prev => ({
        ...prev,
        fontFamily: fontMatch ? fontMatch[1].trim() : prev.fontFamily,
        colors: {
          gradientStart: rgbToHex(topMatch[1]),
          gradientMiddle: rgbToHex(midMatch[1]),
          gradientEnd: rgbToHex(botMatch[1]),
          text: rgbToHex(textMatch[1]),
        }
      }));
    }
  };

  // Pick up LinkedIn auth token from redirect
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const linkedinParam = params.get('linkedin');
    if (linkedinParam) {
      const linkedinData = new URLSearchParams(linkedinParam);
      setLinkedin({
        token: linkedinData.get('token'),
        name: linkedinData.get('name'),
        sub: linkedinData.get('sub'),
      });
      // Clean URL
      window.history.replaceState({}, '', '/');
    }
  }, []);

  const connectLinkedin = () => {
    window.location.href = '/api/linkedin/auth';
  };

  const postToLinkedin = async () => {
    if (!linkedin.token || !linkedinPost.trim()) return;

    setLinkedinStatus('posting');

    try {
      // Build PDF as base64
      const pages = buildPdfPageOrder();
      let pdfBase64 = null;

      if (pages.length > 0) {
        const pdf = new jsPDF({ orientation: 'portrait', unit: 'px', format: [1080, 1080] });
        for (let i = 0; i < pages.length; i++) {
          if (i > 0) pdf.addPage([1080, 1080]);
          pdf.addImage(pages[i], 'PNG', 0, 0, 1080, 1080);
        }
        pdfBase64 = pdf.output('datauristring').split(',')[1];
      }

      const res = await fetch('/api/linkedin/post', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          token: linkedin.token,
          authorUrn: linkedin.sub,
          text: linkedinPost,
          pdfBase64,
        }),
      });

      const data = await res.json();
      if (data.success) {
        setLinkedinStatus('success');
      } else {
        setLinkedinStatus('error');
        console.error('LinkedIn post error:', data);
      }
    } catch (err) {
      setLinkedinStatus('error');
      console.error('LinkedIn post error:', err);
    }
  };

  const stripMarkdown = (text) => {
    return text
      .replace(/\*\*([^*]+)\*\*/g, '$1')  // **bold**
      .replace(/\*([^*]+)\*/g, '$1')       // *italic*
      .replace(/~([^~]+)~/g, '$1')         // ~strike~
      .replace(/\{[slx]\}/g, '')           // {s} {l} {x}
      .replace(/\{#[0-9a-fA-F]{3,6}\}/g, '') // {#hexcolor}
      .replace(/\{\/\}/g, '')              // {/} color close
      .replace(/^\s*>+\s?/gm, '')          // leading > indent markers
      .replace(/\^\^\^/g, '')              // ^^^
      .replace(/\/\/\//g, '\n\n')          // /// → paragraph break
      .replace(/\n{3,}/g, '\n\n')          // collapse extra newlines
      .trim();
  };

  const getPlainText = () => stripMarkdown(essay);

  const copyPlainText = () => {
    navigator.clipboard.writeText(getPlainText());
    setPlainTextCopied(true);
    setTimeout(() => setPlainTextCopied(false), 2000);
  };

  // Build a Substack-ready version of the piece: the prose with *italic*/**bold**/~strike~
  // turned into real formatting, and the inserted photos placed inline at their spots.
  // Images use the published davebalter.com URLs when available (they import cleanly on
  // paste); otherwise they fall back to the in-tool image data (may need re-dropping).
  const essayToSubstack = () => {
    const SITE = 'https://davebalter.com';
    const slug = publishSlug || slugify(pieceTitle);
    const hosted = (!!publishSlug || publishStatus === 'success') && !!slug;
    const esc = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    // Escape first (so stage directions like <waits...> survive as text), then apply emphasis.
    const inline = s => esc(s)
      .replace(/\{[slx]\}/g, '')                 // slide-only size tokens — drop
      .replace(/\{#[0-9a-fA-F]{3,6}\}/g, '')      // color open — drop, keep the text
      .replace(/\{\/\}/g, '')                     // color close — drop
      .replace(/\*\*([^*]+?)\*\*/g, '<strong>$1</strong>')
      .replace(/\*([^*]+?)\*/g, '<em>$1</em>')
      .replace(/~([^~]+?)~/g, '<s>$1</s>');
    const lineToP = raw => {
      let line = raw.trim();
      if (!line || line === '^^^') return '';     // spacing markers
      while (line.startsWith('>')) line = line.slice(1).trim(); // indent markers
      if (line.startsWith('-')) line = line.slice(1).trim();    // bullet marker
      const html = inline(line).trim();
      return html ? `<p>${html}</p>` : '';
    };
    const imgTag = (dataUrl, pos, idx) => {
      const ext = /^data:image\/gif/i.test(dataUrl) ? 'gif' : 'jpg';
      const src = hosted ? `${SITE}/essays/${slug}/photo-${pos}-${idx}.${ext}` : dataUrl;
      return `<p><img src="${src}" alt="" /></p>`;
    };
    const slidesArr = slides.length ? slides : essay.split('///').map(s => s.trim()).filter(Boolean);
    const out = [];
    for (let i = 0; i < slidesArr.length; i++) {
      (insertedImages[i] || []).forEach((img, idx) => out.push(imgTag(img, i, idx))); // photos before slide i
      slidesArr[i].split('\n').forEach(l => { const p = lineToP(l); if (p) out.push(p); });
    }
    (insertedImages[slidesArr.length] || []).forEach((img, idx) => out.push(imgTag(img, slidesArr.length, idx))); // after last
    return { html: out.join('\n'), plain: getPlainText(), hosted, hasImages: Object.keys(insertedImages).length > 0 };
  };

  const copyForSubstack = async () => {
    const { html, plain, hosted, hasImages } = essayToSubstack();
    if (!plain.trim()) { setSubstackCopied('error: paste your essay first'); setTimeout(() => setSubstackCopied(''), 2500); return; }
    try {
      if (navigator.clipboard && window.ClipboardItem) {
        await navigator.clipboard.write([new ClipboardItem({
          'text/html': new Blob([html], { type: 'text/html' }),
          'text/plain': new Blob([plain], { type: 'text/plain' }),
        })]);
      } else {
        await navigator.clipboard.writeText(plain);
      }
      const tag = publishUnlocked && publishCategory.trim() ? ` — tag it “${publishCategory.trim()}”` : '';
      setSubstackCopied(hasImages && !hosted
        ? '✓ copied — but publish to davebalter.com first so the photos come through'
        : `✓ copied — paste into a new Substack draft${tag}`);
      setTimeout(() => setSubstackCopied(''), 4000);
    } catch (err) {
      setSubstackCopied('error: ' + err.message);
      setTimeout(() => setSubstackCopied(''), 4000);
    }
  };

  // The newsletter-article version for LinkedIn: same prose and photos as the Substack
  // copy. In Dave's own (unlocked) mode it closes with the line pointing to Substack.
  const copyForLinkedin = async () => {
    const { html, plain } = essayToSubstack();
    if (!plain.trim()) { setLinkedinCopied('error: paste your essay first'); setTimeout(() => setLinkedinCopied(''), 2500); return; }
    const cta = publishUnlocked
      ? `<hr><p><em>These come by email every Tuesday. If you’d rather not depend on LinkedIn’s mood: <a href="${WRITING.substack}">drclot.substack.com</a></em></p>`
      : '';
    const ctaPlain = publishUnlocked ? `\n\nThese come by email every Tuesday. If you’d rather not depend on LinkedIn’s mood: drclot.substack.com` : '';
    try {
      await navigator.clipboard.write([new ClipboardItem({
        'text/html': new Blob([html + cta], { type: 'text/html' }),
        'text/plain': new Blob([plain + ctaPlain], { type: 'text/plain' }),
      })]);
      setLinkedinCopied('✓ copied — paste into a LinkedIn article (title goes in its own field)');
    } catch (err) { setLinkedinCopied('error: ' + err.message); }
    setTimeout(() => setLinkedinCopied(''), 4000);
  };

  // Drafts the week's surrounding copy — LinkedIn carousel post, first comment, Instagram
  // caption, Substack subtitle, and the LinkedIn newsletter share line — in Dave's voice.
  const writePosts = async () => {
    const text = getPlainText();
    if (!text.trim()) { setPostsStatus('error: paste your essay first'); return; }
    setPostsStatus('loading'); setPosts(null);
    try {
      const res = await fetch('/api/posts', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ passphrase: publishPass, title: pieceTitle.trim(), text }),
      });
      const data = await res.json();
      if (!data.success) {
        if (res.status === 401) { setPublishUnlocked(false); localStorage.removeItem('davebalter_pass'); }
        setPostsStatus('error: ' + (data.error || 'could not write the posts')); return;
      }
      setPosts(data.posts); setPostsStatus('');
    } catch (err) { setPostsStatus('error: ' + err.message); }
  };

  const copyPost = (key, value) => {
    navigator.clipboard.writeText(value);
    setPostCopied(key); setTimeout(() => setPostCopied(''), 1800);
  };

  const suggestPalettes = async () => {
    const text = getPlainText();
    if (!text.trim()) { setPaletteStatus('error: paste your essay first'); return; }
    setPaletteStatus('loading');
    setSuggestedPalettes([]);
    try {
      const res = await fetch('/api/palette', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ passphrase: publishPass, text }),
      });
      const data = await res.json();
      if (!data.success) {
        if (res.status === 401) { setPublishUnlocked(false); localStorage.removeItem('davebalter_pass'); }
        setPaletteStatus('error: ' + (data.error || 'could not generate palettes'));
        return;
      }
      setSuggestedPalettes(data.palettes);
      setPaletteStatus('');
    } catch (err) {
      setPaletteStatus('error: ' + err.message);
    }
  };

  const generateLinkedinPrompt = () => {
    const slideText = slides.join('\n\n---\n\n');
    const prompt = `I'm posting a slide carousel on LinkedIn with the following content. Write me a LinkedIn post to accompany it.

Rules:
- 3-5 sentences, conversational, not corporate
- Don't start with "I" — LinkedIn buries those posts
- End with a question or invitation to engage
- Match the tone of the writing — direct, warm, a little irreverent
- No hashtags unless they feel natural
- This is a personal essay/story, not thought leadership

Here's the slide content:

${slideText}`;

    setGeneratedPrompt(prompt);
    setPromptCopied(false);
  };

  const copyPrompt = () => {
    navigator.clipboard.writeText(generatedPrompt);
    setPromptCopied(true);
    setTimeout(() => setPromptCopied(false), 2000);
  };

  const fonts = [
    'Alegreya',
    'Arial',
    'Bitter',
    'Bodoni Moda',
    'Bree Serif',
    'Caprasimo',
    'Cormorant Garamond',
    'Courier New',
    'Crimson Text',
    'DM Sans',
    'DM Serif Display',
    'EB Garamond',
    'Fraunces',
    'Georgia',
    'Helvetica',
    'IBM Plex Mono',
    'Inter',
    'JetBrains Mono',
    'Lato',
    'Libre Baskerville',
    'Literata',
    'Lora',
    'Merriweather',
    'Montserrat',
    'Newsreader',
    'Open Sans',
    'Palatino',
    'Playfair Display',
    'Raleway',
    'Shrikhand',
    'Source Serif 4',
    'Space Mono',
    'Special Elite',
    'Spectral',
    'Syne',
    'Times New Roman',
    'Unbounded',
    'Verdana',
  ];

  const generateSlides = () => {
    setSlides(essay.split('///').map(slide => slide.trim()).filter(slide => slide.length > 0));
  };

  const loadExample = () => {
    forgetStory();
    setEssay(SAMPLE_ESSAY);
    setPieceTitle('The Sport of Everyday Life');
    setSlides(SAMPLE_ESSAY.split('///').map(slide => slide.trim()).filter(slide => slide.length > 0));
  };

  const parseTextSegments = (text) => {
    const segments = [];
    let currentText = '';
    let bold = false, italic = false, strike = false;
    let currentSize = 'normal';
    let currentColor = null;
    let i = 0;

    const addSegment = () => {
      if (currentText) {
        segments.push({
          text: currentText,
          bold, italic, strike,
          size: currentSize,
          color: currentColor
        });
        currentText = '';
      }
    };

    // {#rrggbb} or {#rgb} opens a color; {/} closes it back to the slide default.
    const colorOpenMatch = () => {
      const m = text.slice(i).match(/^\{#([0-9a-fA-F]{6}|[0-9a-fA-F]{3})\}/);
      return m ? m[0] : null;
    };

    while (i < text.length) {
      const colorTag = colorOpenMatch();
      if (colorTag) {
        addSegment();
        currentColor = '#' + colorTag.slice(2, -1);
        i += colorTag.length;
      }
      else if (text[i] === '{' && text[i+1] === '/' && text[i+2] === '}') {
        addSegment();
        currentColor = null;
        i += 3;
      }
      else if (text[i] === '~') {
        addSegment();
        strike = !strike;
        i += 1;
      }
      else if (i + 2 < text.length && text[i] === '{' &&
          (text[i+1] === 's' || text[i+1] === 'l' || text[i+1] === 'x') &&
          text[i+2] === '}') {
        addSegment();
        if (text[i+1] === 's') currentSize = 'small';
        else if (text[i+1] === 'l') currentSize = 'large';
        else currentSize = 'xlarge';
        i += 3;
      }
      // ** = bold, * = italic, *** = both (handled as ** then *)
      else if (text[i] === '*' && text[i+1] === '*') {
        addSegment();
        bold = !bold;
        i += 2;
      }
      else if (text[i] === '*') {
        addSegment();
        italic = !italic;
        i += 1;
      }
      else {
        currentText += text[i];
        i += 1;
      }
    }

    addSegment();

    return segments;
  };

  const processText = (text) => {
    const segments = parseTextSegments(text);
    return segments.map((segment, i) => {
      let style = {};

      if (segment.size === 'small') {
        style.fontSize = '0.7em';
      } else if (segment.size === 'large') {
        style.fontSize = '1.3em';
      } else if (segment.size === 'xlarge') {
        style.fontSize = '1.7em';
      }

      if (segment.bold) style.fontWeight = 'bold';
      if (segment.italic) style.fontStyle = 'italic';
      if (segment.strike) style.textDecoration = 'line-through';
      if (segment.color) style.color = segment.color;
      return <span key={i} style={style}>{segment.text}</span>;
    });
  };

  const renderToCanvas = async (text, index, contentSlideCount) => {
    const canvas = canvasRef.current;
    const ctx = canvas.getContext('2d');
    const slideOverrides = styles.slideSpecific[index] || {};
    const scale = slideOverrides.scale || 1;
    const slideColors = {
      gradientStart: slideOverrides.colors?.gradientStart || styles.colors.gradientStart,
      gradientMiddle: slideOverrides.colors?.gradientMiddle || styles.colors.gradientMiddle,
      gradientEnd: slideOverrides.colors?.gradientEnd || styles.colors.gradientEnd,
      text: slideOverrides.colors?.text || styles.colors.text,
    };

    ctx.clearRect(0, 0, 1080, 1080);
    const gradient = ctx.createLinearGradient(0, 0, 1080, 1080);
    gradient.addColorStop(0, slideColors.gradientStart);
    gradient.addColorStop(0.5, slideColors.gradientMiddle);
    gradient.addColorStop(1, slideColors.gradientEnd);
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, 1080, 1080);

    const renderLine = (line, x, y, fontSize) => {
      const scaledSize = fontSize * parseFloat(scale);
      ctx.fillStyle = slideColors.text;
      const maxWidth = 1000 - x;
      let currentY = y;

      const segments = parseTextSegments(line);
      let currentX = x;
      let lines = [];

      segments.forEach(segment => {
        const words = segment.text.split(' ');
        words.forEach((word, i) => {
          const wordWithSpace = i < words.length - 1 ? word + ' ' : word;
          lines.push({
            text: wordWithSpace,
            bold: segment.bold,
            italic: segment.italic,
            strike: segment.strike,
            size: segment.size,
            color: segment.color
          });
        });
      });

      let lineContent = [];
      let lineWidth = 0;

      const renderCurrentLine = () => {
        if (lineContent.length === 0) return;

        currentX = x;
        lineContent.forEach(item => {
          let adjustedSize = scaledSize;
          if (item.size === 'small') adjustedSize = scaledSize * 0.7;
          if (item.size === 'large') adjustedSize = scaledSize * 1.3;
          if (item.size === 'xlarge') adjustedSize = scaledSize * 1.7;

          const fontPrefix = `${item.italic ? 'italic ' : ''}${item.bold ? 'bold ' : ''}`;
          ctx.font = `${fontPrefix}${adjustedSize}px ${styles.fontFamily}`;
          ctx.fillStyle = item.color || slideColors.text;

          ctx.fillText(item.text, currentX, currentY);

          if (item.strike) {
            const metrics = ctx.measureText(item.text);
            const textWidth = metrics.width;
            const strikeY = currentY - adjustedSize * 0.3;
            ctx.lineWidth = Math.max(1, adjustedSize * 0.05);
            ctx.strokeStyle = item.color || slideColors.text;
            ctx.beginPath();
            ctx.moveTo(currentX, strikeY);
            ctx.lineTo(currentX + textWidth, strikeY);
            ctx.stroke();
          }

          currentX += ctx.measureText(item.text).width;
        });

        const largestSizeInLine = Math.max(...lineContent.map(item => {
          if (item.size === 'small') return scaledSize * 0.7;
          if (item.size === 'large') return scaledSize * 1.3;
          if (item.size === 'xlarge') return scaledSize * 1.7;
          return scaledSize;
        }));

        const lineSpacingFactor = largestSizeInLine > scaledSize * 1.5 ? 1.6 :
                                 largestSizeInLine > scaledSize * 1.2 ? 1.5 :
                                 1.4;

        currentY += largestSizeInLine * lineSpacingFactor;
        lineContent = [];
        lineWidth = 0;
      };

      lines.forEach(item => {
        let adjustedSize = scaledSize;
        if (item.size === 'small') adjustedSize = scaledSize * 0.7;
        if (item.size === 'large') adjustedSize = scaledSize * 1.3;
        if (item.size === 'xlarge') adjustedSize = scaledSize * 1.7;

        const fontPrefix = `${item.italic ? 'italic ' : ''}${item.bold ? 'bold ' : ''}`;
        ctx.font = `${fontPrefix}${adjustedSize}px ${styles.fontFamily}`;
        const wordWidth = ctx.measureText(item.text).width;

        if (lineWidth + wordWidth > maxWidth) {
          renderCurrentLine();
        }

        lineContent.push(item);
        lineWidth += wordWidth;
      });

      renderCurrentLine();

      return currentY - y;
    };

    let currentY = 200;
    const lines = text.split('\n');

    for (let i = 0; i < lines.length; i++) {
      if (!lines[i].trim()) continue;
      if (lines[i].trim() === '^^^') {
        currentY += 30;
        continue;
      }

      let fontSize, xPos;
      let trimmedLine = lines[i].trim();

      // Leading '>' marks indentation; each '>' adds one indent level
      let indentLevel = 0;
      while (trimmedLine.startsWith('>')) {
        indentLevel += 1;
        trimmedLine = trimmedLine.slice(1).trim();
      }
      const indentOffset = indentLevel * 60;

      if (i === 0 && index === 0) {
        fontSize = styles.fontSize.normal;
        xPos = 80 + indentOffset;
      } else if (trimmedLine.startsWith('-')) {
        fontSize = styles.fontSize.bullet;
        xPos = 110 + indentOffset;
        // Set colour and size first: on a slide's first line the context still holds the
        // background gradient, which drew the bullet invisibly.
        ctx.fillStyle = slideColors.text;
        ctx.font = `${fontSize * parseFloat(scale)}px ${styles.fontFamily}`;
        ctx.fillText('•', 80 + indentOffset, currentY);
      } else {
        fontSize = styles.fontSize.normal;
        xPos = 80 + indentOffset;
      }

      const lineText = trimmedLine.startsWith('-') ? trimmedLine.slice(1).trim() : trimmedLine;
      const lineHeight = renderLine(lineText, xPos, currentY, fontSize);
      currentY += lineHeight;

      const nextLine = lines[i + 1];
      if (nextLine === undefined) {
      } else if (nextLine.trim() === '') {
        currentY += 40;
      } else if (trimmedLine.startsWith('-')) {
        currentY += 10;
      }
    }

    if (showPageNumbers) {
      ctx.textAlign = 'center';
      ctx.font = `${18 * scale}px ${styles.fontFamily}`;
      ctx.fillStyle = slideColors.text;
      ctx.globalAlpha = 0.7;
      const totalPages = totalPagesOverride !== null ? totalPagesOverride : contentSlideCount;
      ctx.fillText(`${index + 1} / ${totalPages}`, 540, 1040);
      ctx.globalAlpha = 1.0;
      ctx.textAlign = 'left';
    }

    if (showWatermark) {
      ctx.textAlign = 'left';
      ctx.globalAlpha = 0.35;

      ctx.font = `bold ${28 * scale}px Arial`;
      ctx.fillText('EGGY', 50, 990);

      ctx.font = `${20 * scale}px ${styles.fontFamily}`;
      ctx.fillText("Doctor Clot's Diary", 50, 1020);

      ctx.textAlign = 'left';
      ctx.globalAlpha = 1.0;
    }

    if (madeWithSlides[index]) {
      ctx.textAlign = 'left';
      ctx.globalAlpha = 0.25;
      ctx.font = `${14 * scale}px ${styles.fontFamily}`;
      ctx.fillText('mystoryshelf.com', 50, 1050);
      ctx.globalAlpha = 1.0;
    }

    return canvas.toDataURL('image/png');
  };

  const renderBlankSlide = () => {
    const canvas = canvasRef.current;
    const ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, 1080, 1080);
    const gradient = ctx.createLinearGradient(0, 0, 1080, 1080);
    gradient.addColorStop(0, styles.colors.gradientStart);
    gradient.addColorStop(0.5, styles.colors.gradientMiddle);
    gradient.addColorStop(1, styles.colors.gradientEnd);
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, 1080, 1080);
    return canvas.toDataURL('image/png');
  };

  const renderGenRef = useRef(0);
  const renderAllSlides = useCallback(async () => {
    const gen = ++renderGenRef.current;
    if (slides.length === 0) {
      setSlideImages([]);
      return;
    }
    // A font that loads on demand: hold the slides (and every export built from
    // them) until its files are in, so nothing is drawn in a fallback face.
    if (!isFontReady(styles.fontFamily)) {
      setSlideImages([]);
      await ensureFont(styles.fontFamily);
      if (gen !== renderGenRef.current) return;
    }
    const contentCount = slides.length;
    const images = [];
    for (let i = 0; i < slides.length; i++) {
      const img = await renderToCanvas(slides[i], i, contentCount);
      images.push(img);
    }
    images.push(renderBlankSlide());
    if (gen !== renderGenRef.current) return;
    setSlideImages(images);
  }, [slides, styles, showWatermark, showPageNumbers, madeWithSlides, totalPagesOverride]);

  useEffect(() => {
    renderAllSlides();
  }, [renderAllSlides]);

  const slugify = (text) => text.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

  const downloadSlide = (dataUrl, index) => {
    const link = document.createElement('a');
    const prefix = pieceTitle.trim() ? slugify(pieceTitle) : 'slide';
    link.download = `${prefix}-${String(index + 1).padStart(2, '0')}.png`;
    link.href = dataUrl;
    link.click();
  };

  const downloadAll = () => {
    slideImages.forEach((img, i) => {
      setTimeout(() => downloadSlide(img, i), i * 200);
    });
    setShowThanks(true);
  };

  const handleImageInsert = (position, file) => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (e) => {
      setInsertedImages(prev => ({
        ...prev,
        [position]: [...(prev[position] || []), e.target.result]
      }));
    };
    reader.readAsDataURL(file);
  };

  const removeInsertedImage = (position, imageIndex) => {
    setInsertedImages(prev => {
      const updated = { ...prev };
      updated[position] = updated[position].filter((_, i) => i !== imageIndex);
      if (updated[position].length === 0) delete updated[position];
      return updated;
    });
  };

  const buildPdfPageOrder = () => {
    const pages = [];
    for (let i = 0; i < slides.length; i++) {
      // Images inserted before this slide (position = index)
      if (insertedImages[i]) {
        insertedImages[i].forEach(img => pages.push(img));
      }
      // The slide itself
      if (slideImages[i]) pages.push(slideImages[i]);
    }
    // Images after the last slide (position = slides.length)
    if (insertedImages[slides.length]) {
      insertedImages[slides.length].forEach(img => pages.push(img));
    }
    return pages;
  };

  // Send the full carousel (slides + placed photos, in posting order) to a Photos album on
  // Dave's Mac via the archive bridge; iCloud Photos carries it to his phone for posting.
  const [phoneStatus, setPhoneStatus] = useState('');
  const sendToPhone = async () => {
    const pages = buildPdfPageOrder();
    if (!pages.length) return;
    setPhoneStatus('sending');
    try {
      const r = await fetch('http://127.0.0.1:4178/photos', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title: pieceTitle.trim() || 'story', images: pages }),
      });
      const d = await r.json();
      if (!d.ok) { setPhoneStatus('error: ' + d.error); return; }
      setPhoneStatus(`✓ ${d.sent} images in Photos → “${d.album}”${pages.length > 20 ? ' — note: Instagram allows 20 per post' : ''}. It’ll be on your phone once iCloud syncs.`);
    } catch (err) { setPhoneStatus('error: the archive bridge isn’t answering (' + err.message + ')'); }
  };

  const createPdf = async () => {
    const pages = buildPdfPageOrder();
    if (pages.length === 0) return;

    const pdf = new jsPDF({ orientation: 'portrait', unit: 'px', format: [1080, 1080] });

    for (let i = 0; i < pages.length; i++) {
      if (i > 0) pdf.addPage([1080, 1080]);
      pdf.addImage(pages[i], 'PNG', 0, 0, 1080, 1080);
    }

    const pdfName = pieceTitle.trim() ? `${slugify(pieceTitle)}.pdf` : 'slides.pdf';
    pdf.save(pdfName);
    setShowThanks(true);
  };

  // --- Vertical export (9:16) for Reels / TikTok / Shorts --------------------
  // Each slide and photo becomes a 1080x1920 frame: the square centred on the story's
  // own gradient, which keeps it clear of the platforms' buttons and captions. Adds an
  // end card and a reading script cut near 55 seconds at a slide break (the point
  // where a short video should stop and send people to the full story), with a
  // per-frame duration for CapCut. The words are Dave's, verbatim; only markup is removed.
  const [verticalStatus, setVerticalStatus] = useState('');
  const [reelPlan, setReelPlan] = useState(null);   // frames to read, from the last vertical export
  const plainSlide = (t) => (t || '').replace(/\{[^}]*\}/g, '').replace(/\^\^\^/g, '').replace(/>{2,}/g, '')
    .replace(/[*~]/g, '').replace(/[ \t]+/g, ' ').replace(/\n{2,}/g, '\n').trim();
  const slideColorsAt = (i) => ({ ...styles.colors, ...((styles.slideSpecific[i] || {}).colors || {}) });
  const verticalFrame = (src, colors) => new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      const c = document.createElement('canvas'); c.width = 1080; c.height = 1920;
      const g = c.getContext('2d');
      const grad = g.createLinearGradient(0, 0, 0, 1920);
      grad.addColorStop(0, colors.gradientStart); grad.addColorStop(0.5, colors.gradientMiddle); grad.addColorStop(1, colors.gradientEnd);
      g.fillStyle = grad; g.fillRect(0, 0, 1080, 1920);
      const side = Math.min(img.width, img.height);
      g.drawImage(img, (img.width - side) / 2, (img.height - side) / 2, side, side, 0, 420, 1080, 1080);
      resolve(c.toDataURL('image/jpeg', 0.92));
    };
    img.onerror = () => resolve(null);
    img.src = src;
  });
  const verticalEndCard = (colors) => {
    const c = document.createElement('canvas'); c.width = 1080; c.height = 1920;
    const g = c.getContext('2d');
    const grad = g.createLinearGradient(0, 0, 0, 1920);
    grad.addColorStop(0, colors.gradientStart); grad.addColorStop(0.5, colors.gradientMiddle); grad.addColorStop(1, colors.gradientEnd);
    g.fillStyle = grad; g.fillRect(0, 0, 1080, 1920);
    g.fillStyle = colors.text; g.textAlign = 'center';
    const font = styles.fontFamily || 'Georgia';
    g.font = `600 64px "${font}", Georgia, serif`; g.fillText('The rest of the story', 540, 820);
    const words = (pieceTitle.trim() || 'Mostly True Stories').split(' '); let line = '', y = 930;
    g.font = `italic 56px "${font}", Georgia, serif`;
    words.forEach((w) => { const t = line ? line + ' ' + w : w; if (g.measureText(t).width > 900) { g.fillText(line, 540, y); line = w; y += 70; } else line = t; });
    if (line) g.fillText(line, 540, y);
    g.font = `500 44px "${font}", Georgia, serif`; g.fillText('link in bio', 540, y + 140);
    return c.toDataURL('image/jpeg', 0.92);
  };
  const exportVertical = async () => {
    if (!slideImages.length) return;
    await ensureFont(styles.fontFamily);
    setVerticalStatus('building');
    const WPM = 150, TARGET = 55;
    const order = [];
    for (let i = 0; i < slides.length; i++) {
      (insertedImages[i] || []).forEach((src) => order.push({ kind: 'photo', src, colors: slideColorsAt(i) }));
      if (slideImages[i]) order.push({ kind: 'slide', src: slideImages[i], text: plainSlide(slides[i]), colors: slideColorsAt(i) });
    }
    (insertedImages[slides.length] || []).forEach((src) => order.push({ kind: 'photo', src, colors: slideColorsAt(slides.length - 1) }));
    const frames = [], rows = [], reelFrames = []; let secs = 0, cutAt = null, read = [];
    for (let k = 0; k < order.length; k++) {
      const f = await verticalFrame(order[k].src, order[k].colors);
      if (!f) continue;
      frames.push(f);
      if (cutAt === null) reelFrames.push({ n: frames.length, kind: order[k].kind, text: order[k].kind === 'slide' ? order[k].text : '' });
      const words = order[k].kind === 'slide' ? order[k].text.split(/\s+/).filter(Boolean).length : 0;
      const dur = order[k].kind === 'slide' ? Math.max(2.5, Math.round((words / WPM) * 60 * 10) / 10) : 2.5;
      // stop before a slide that would run the read past 60s (always read at least two slides)
      if (cutAt === null && read.length >= 2 && secs + dur > 60) cutAt = frames.length - 1;
      if (cutAt === null) { secs += dur; if (order[k].kind === 'slide') read.push(order[k].text); }
      rows.push(`| ${String(frames.length).padStart(2, '0')} | ${order[k].kind} | ${dur}s | ${order[k].kind === 'slide' ? order[k].text.split('\n')[0].slice(0, 60) : '(photo)'} |`);
      if (cutAt === null && secs >= TARGET && read.length >= 2) cutAt = frames.length;
    }
    frames.push(verticalEndCard(slideColorsAt(0)));
    rows.push(`| ${String(frames.length).padStart(2, '0')} | end card | 3s | The rest of the story, link in bio |`);
    const firstLine = (order.find((o) => o.kind === 'slide')?.text || '').split('\n')[0];
    const script = [
      `# ${pieceTitle.trim() || 'Story'}: short video script`, '',
      `Frames: 1080x1920 in this folder. Read to the cut, then show the end card.`, '',
      `## Hook (first 2 seconds, on screen and spoken)`, `A: ${firstLine}`, `B: (pick the story's strangest line; test A vs B)`, '',
      `## Read this (${Math.round(secs)}s at ${WPM} wpm, cut after frame ${cutAt || frames.length - 1})`, '', read.join('\n\n'), '',
      `## Frame timings`, '| # | kind | seconds | starts with |', '|--|--|--|--|', ...rows, '',
      `## Caption`, posts?.instagram_caption || '(run Write the posts, or write one that builds to the story)', '',
      `## CapCut`, `1. New project, 9:16. Import the frames in order, set each to its seconds above.`,
      `2. Drop in your voice recording. Text > Auto captions. Keep captions above the bottom 400px.`,
      `3. Trim to the cut frame and add the end card. Export 1080p, 30fps.`, '',
    ].join('\n');
    const slug = publishSlug || slugify(pieceTitle) || 'story';
    try {
      const r = await fetch(`${BRIDGE}/vertical`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ slug, frames, script }) });
      const d = await r.json();
      if (!d.ok) throw new Error(d.error);
      setVerticalStatus(`✓ ${d.frames} vertical frames + script saved to ~/chief/social/${slug}/vertical`);
      // frames past the cut were pushed to reelFrames before the cut was known; trim them
      setReelPlan({ slug, frames: cutAt ? reelFrames.filter((f) => f.n <= cutAt) : reelFrames });
    } catch {
      frames.forEach((f, i) => setTimeout(() => { const a = document.createElement('a'); a.href = f; a.download = `${slug}-vertical-${String(i + 1).padStart(2, '0')}.jpg`; a.click(); }, i * 200));
      const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([script], { type: 'text/markdown' })); a.download = `${slug}-vertical-script.md`;
      setTimeout(() => a.click(), frames.length * 200 + 200);
      setVerticalStatus(`✓ downloading ${frames.length} vertical frames + script`);
    }
  };

  // --- Record reel: teleprompter + voice → finished MP4 on Dave's Mac ---------
  // Dave reads each frame aloud and presses Space to move on; the presses time the cuts.
  // Audio is captured as plain 16-bit WAV (every Apple tool reads it), sent to the
  // bridge with the timings, and assembled there into vertical/reel.mp4.
  const [rec, setRec] = useState(null); // null | {i, t0, marks, state, msg}
  const recRef = useRef(null);
  const startReel = async () => {
    if (!reelPlan) return;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: true } });
      const ctx = new AudioContext();
      const src = ctx.createMediaStreamSource(stream);
      const proc = ctx.createScriptProcessor(4096, 1, 1);
      const chunks = [];
      proc.onaudioprocess = (e) => chunks.push(new Float32Array(e.inputBuffer.getChannelData(0)));
      src.connect(proc); proc.connect(ctx.destination);
      recRef.current = { stream, ctx, proc, chunks };
      setRec({ i: 0, t0: performance.now(), marks: [], state: 'recording' });
    } catch (err) { setRec({ state: 'error', msg: 'Microphone not available: ' + err.message }); }
  };
  const wavFrom = (chunks, rate) => {
    const len = chunks.reduce((n, c) => n + c.length, 0);
    const buf = new ArrayBuffer(44 + len * 2), v = new DataView(buf);
    const w = (o, str) => [...str].forEach((ch, k) => v.setUint8(o + k, ch.charCodeAt(0)));
    w(0, 'RIFF'); v.setUint32(4, 36 + len * 2, true); w(8, 'WAVE'); w(12, 'fmt ');
    v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
    v.setUint32(24, rate, true); v.setUint32(28, rate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true);
    w(36, 'data'); v.setUint32(40, len * 2, true);
    let o = 44; chunks.forEach((c) => c.forEach((x) => { v.setInt16(o, Math.max(-1, Math.min(1, x)) * 0x7fff, true); o += 2; }));
    return new Blob([buf], { type: 'audio/wav' });
  };
  const finishReel = async (marks, t0) => {
    const r = recRef.current; if (!r) return;
    r.proc.disconnect(); r.stream.getTracks().forEach((t) => t.stop());
    const rate = r.ctx.sampleRate; await r.ctx.close();
    const wav = wavFrom(r.chunks, rate);
    const audio = await new Promise((res) => { const fr = new FileReader(); fr.onload = () => res(fr.result); fr.readAsDataURL(wav); });
    const edges = [t0, ...marks];
    const timings = reelPlan.frames.map((f, k) => ({ n: f.n, seconds: Math.max(0.8, ((edges[k + 1] ?? edges[k] + 2500) - edges[k]) / 1000) }));
    setRec({ state: 'building' });
    try {
      const resp = await fetch(`${BRIDGE}/reel`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ slug: reelPlan.slug, audio, timings }) });
      const d = await resp.json();
      if (!d.ok) throw new Error(d.error);
      setRec({ state: 'done', msg: `✓ ${d.seconds}s reel saved: ~/chief/social/${reelPlan.slug}/vertical/reel.mp4. Tell Claude to post it.` });
    } catch (err) { setRec({ state: 'error', msg: 'Could not build the reel: ' + err.message }); }
  };
  const nextReel = useCallback(() => {
    setRec((cur) => {
      if (!cur || cur.state !== 'recording') return cur;
      const marks = [...cur.marks, performance.now()];
      if (cur.i + 1 >= reelPlan.frames.length) { setTimeout(() => finishReel(marks, cur.t0), 0); return { ...cur, marks, state: 'stopping' }; }
      return { ...cur, i: cur.i + 1, marks };
    });
  }, [reelPlan]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!rec || rec.state !== 'recording') return;
    const onKey = (e) => { if (e.code === 'Space') { e.preventDefault(); nextReel(); } if (e.code === 'Escape') { recRef.current?.stream.getTracks().forEach((t) => t.stop()); setRec(null); } };
    window.addEventListener('keydown', onKey); return () => window.removeEventListener('keydown', onKey);
  }, [rec, nextReel]);

  // --- Publish to davebalter.com -------------------------------------------
  const hexTriple = (hex) => `${parseInt(hex.slice(1, 3), 16)},${parseInt(hex.slice(3, 5), 16)},${parseInt(hex.slice(5, 7), 16)}`;

  // Resize an inserted photo (data URL) to web size and return base64 (no prefix).
  const resizeForWeb = (dataUrl, maxDim = 1280, quality = 0.86) => new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
      const w = Math.round(img.width * scale);
      const h = Math.round(img.height * scale);
      const c = document.createElement('canvas');
      c.width = w; c.height = h;
      c.getContext('2d').drawImage(img, 0, 0, w, h);
      resolve(c.toDataURL('image/jpeg', quality).split(',')[1]);
    };
    img.onerror = reject;
    img.src = dataUrl;
  });

  // Per-slide overrides (custom colors, text scale), keyed by slide index, as one line of
  // JSON. Kept in the essay so a re-import restores them and the site shows them too.
  const slideStylesLine = () => {
    const out = {};
    Object.entries(styles.slideSpecific || {}).forEach(([i, o]) => {
      if (Number(i) >= slides.length || !o) return;
      const keep = {};
      if (o.colors) keep.colors = o.colors;
      if (o.scale && String(o.scale) !== '1') keep.scale = o.scale;
      if (Object.keys(keep).length) out[i] = keep;
    });
    return Object.keys(out).length ? JSON.stringify(out) : '';
  };

  const buildEssayMarkdown = (photoAfterStr) => {
    const c = styles.colors;
    const fm = [
      '---',
      `id: ${storyId}`,
      `title: ${pieceTitle.trim()}`,
      ...(storyFolder ? [`folder: ${storyFolder}`] : []),
      `category: ${publishCategory.trim()}`,
      `date: ${publishDate}`,
      `font: ${styles.fontFamily}`,
      `top: ${hexTriple(c.gradientStart)}`,
      `mid: ${hexTriple(c.gradientMiddle)}`,
      `bot: ${hexTriple(c.gradientEnd)}`,
      `text: ${hexTriple(c.text)}`,
      `engagement: ${parseInt(publishEngagement, 10) || 0}`,
      `photoAfter: ${photoAfterStr}`,
      ...(slideStylesLine() ? [`slideStyles: ${slideStylesLine()}`] : []),
      '---',
    ].join('\n');
    return `${fm}\n${essay.trim()}\n`;
  };

  const unlockPublish = () => {
    if (!publishPass.trim()) return;
    localStorage.setItem('davebalter_pass', publishPass.trim());
    setPublishUnlocked(true);
  };

  // "r,g,b" -> "#rrggbb"
  const tripleToHex = (t) => '#' + (t || '').split(',').map(n => (parseInt(n, 10) || 0).toString(16).padStart(2, '0')).join('');

  // Pull a published story back into the editor so it can be edited and re-published.
  const importFromDavebalter = async (slugArg) => {
    const wanted = (typeof slugArg === 'string' ? slugArg : importSlug).trim();
    if (typeof slugArg === 'string') setImportSlug(slugArg);
    if (!wanted) { setImportStatus('error: enter a story slug or davebalter.com link'); return; }
    setImportStatus('loading');
    try {
      const res = await fetch('/api/import', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ passphrase: publishPass, slug: wanted }),
      });
      const data = await res.json();
      if (!data.success) {
        if (res.status === 401) { setPublishUnlocked(false); localStorage.removeItem('davebalter_pass'); }
        setImportStatus('error: ' + (data.error || 'could not load story'));
        return;
      }

      // Split frontmatter / body.
      const m = /^---\n([\s\S]*?)\n---\n?([\s\S]*)$/.exec(data.markdown);
      if (!m) { setImportStatus('error: could not parse that story file'); return; }
      const fm = {};
      m[1].split('\n').forEach(line => {
        const i = line.indexOf(':');
        if (i > -1) fm[line.slice(0, i).trim()] = line.slice(i + 1).trim();
      });
      const body = m[2].trim();

      if (fm.images && !body) {
        setImportStatus('error: this is an image-only (art-baked) carousel — it can\'t be edited here');
        return;
      }

      // Restore text, title, date, engagement.
      setPieceTitle(fm.title || '');
      setEssay(body);
      setSlides(body.split('///').map(s => s.trim()).filter(Boolean));
      if (fm.date) setPublishDate(fm.date);
      setPublishEngagement(fm.engagement ? String(parseInt(fm.engagement, 10) || 0) : '');
      setPublishCategory(fm.category || '');
      setStoryFolder(fm.folder || ''); // keep it, or re-publishing would drop the archive link
      setStoryId(fm.id || newStoryId()); // a story without one gets it written on re-publish
      setBaseText(body);
      setArchiveStory(null);

      // Restore font + colors.
      setStyles(prev => ({
        ...prev,
        fontFamily: fm.font || prev.fontFamily,
        colors: {
          gradientStart: fm.top ? tripleToHex(fm.top) : prev.colors.gradientStart,
          gradientMiddle: fm.mid ? tripleToHex(fm.mid) : prev.colors.gradientMiddle,
          gradientEnd: fm.bot ? tripleToHex(fm.bot) : prev.colors.gradientEnd,
          text: fm.text ? tripleToHex(fm.text) : prev.colors.text,
        },
        slideSpecific: (() => { try { return fm.slideStyles ? JSON.parse(fm.slideStyles) : {}; } catch { return {}; } })(),
      }));

      // Restore photos at their positions. photoAfter: "0=cover.jpg;4=a.jpg,b.jpg" (0 = cover).
      const byName = {};
      (data.photos || []).forEach(p => { byName[p.name] = p.dataUrl; });
      const placed = {};
      (fm.photoAfter || '').split(';').map(s => s.trim()).filter(Boolean).forEach(part => {
        const eq = part.indexOf('=');
        if (eq < 0) return;
        const pos = parseInt(part.slice(0, eq), 10);
        if (Number.isNaN(pos)) return;
        const urls = part.slice(eq + 1).split(',').map(n => byName[n.trim()]).filter(Boolean);
        if (urls.length) placed[pos] = urls;
      });
      setInsertedImages(placed);

      setPublishSlug(data.slug); // re-publish overwrites this same story
      setPublishStatus('');
      setPublishUrl('');
      setImportStatus(`loaded — editing "${fm.title || data.slug}". Edit, then Publish to update it.`);
    } catch (err) {
      setImportStatus('error: ' + err.message);
    }
  };

  // After a publish, hand the exact carousel (slides as rendered, photos in place), the
  // LinkedIn PDF and any drafted posts to the bridge on Dave's Mac. Claude sets up the
  // Instagram, LinkedIn and Substack posts from there, and Dave approves each one.
  // No bridge (anyone else using the tool) just means no handoff.
  const [handoffStatus, setHandoffStatus] = useState('');
  const handOff = async (url, slug) => {
    const pages = buildPdfPageOrder();
    if (!pages.length) return;
    setHandoffStatus('sending');
    try {
      const pdf = new jsPDF({ orientation: 'portrait', unit: 'px', format: [1080, 1080] });
      pages.forEach((p, i) => { if (i > 0) pdf.addPage([1080, 1080]); pdf.addImage(p, /^data:image\/png/.test(p) ? 'PNG' : 'JPEG', 0, 0, 1080, 1080); });
      const r = await fetch(`${BRIDGE}/handoff`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ slug, id: storyId, title: pieceTitle.trim(), date: publishDate, category: publishCategory.trim(),
                               folder: storyFolder, url, pages, pdf: pdf.output('datauristring'), posts }),
      });
      const d = await r.json();
      setHandoffStatus(d.ok ? `✓ ${d.pages} images + LinkedIn PDF handed off for posting` : 'error: ' + d.error);
    } catch { setHandoffStatus(''); }
  };

  const publishToDavebalter = async (force = false) => {
    if (!pieceTitle.trim()) { setPublishStatus('error: add a Piece Title first (used for the title and URL)'); return; }
    if (!publishCategory.trim()) { setPublishStatus('error: pick a Category first (so it lands in the right filter on the site)'); return; }
    if (!force) {
      const issues = prepublishChecks({ essay, pieceTitle, publishDate, publishCategory });
      const linkedTo = publishSlug || storyFolder;
      if (linkedTo && baseText && wordsKept(baseText, essay) < 0.35) {
        issues.push(`This reads like a different story from the one loaded (“${linkedTo}”) — most of its words are gone. ` +
          (publishSlug ? 'Publishing will replace that story. If this is a new piece, use “publish as a new story instead” below.'
                       : 'It will be published as that archive story and take it out of the queue. If this is a new piece, use Start fresh first.'));
      }
      if (issues.length) { setPrepubIssues(issues); return; }
    }
    setPrepubIssues(null);
    setPublishStatus('publishing');
    setPublishUrl('');
    try {
      // Map inserted photos -> files + photoAfter (position key = "after slide N"; 0 = cover)
      const photos = [];
      const parts = [];
      // A spot typed beside an archive photo but never Added still counts: place it now.
      const images = { ...insertedImages };
      let pending = false;
      for (const ph of archiveStory?.photos || []) {
        const n = parseInt(photoSpot[ph.file], 10);
        if (ph.img && !Number.isNaN(n) && n >= 0) { images[n] = [...(images[n] || []), ph.img]; pending = true; }
      }
      if (pending) { setInsertedImages(images); setPhotoSpot({}); }
      const positions = Object.keys(images).map(Number).sort((a, b) => a - b);
      for (const pos of positions) {
        const imgs = images[pos] || [];
        const names = [];
        for (let idx = 0; idx < imgs.length; idx++) {
          const src = imgs[idx];
          // Animated GIFs: upload the original bytes untouched (re-encoding would flatten them to one frame).
          const isGif = /^data:image\/gif/i.test(src);
          const name = `photo-${pos}-${idx}.${isGif ? 'gif' : 'jpg'}`;
          names.push(name);
          const dataBase64 = isGif ? src.split(',')[1] : await resizeForWeb(src);
          photos.push({ name, dataBase64 });
        }
        if (names.length) parts.push(`${pos}=${names.join(',')}`);
      }
      const essayMarkdown = buildEssayMarkdown(parts.join(';'));

      // Vercel rejects request bodies over ~4.5MB, so a big photo/GIF would fail silently.
      const payloadChars = photos.reduce((n, p) => n + (p.dataBase64 ? p.dataBase64.length : 0), 0);
      if (payloadChars > 4_200_000) {
        const mb = (payloadChars / 1.37e6).toFixed(1);
        setPublishStatus(`error: photos total ~${mb}MB — too large to publish through the tool (limit ~4MB). GIFs are usually the culprit; use a smaller/shorter one, or ask to place it directly.`);
        return;
      }

      const res = await fetch('/api/publish', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ passphrase: publishPass, essayMarkdown, slug: publishSlug || slugify(pieceTitle), title: pieceTitle.trim(), photos,
                               id: storyId, editing: publishSlug }),
      });
      const data = await res.json();
      if (data.success) {
        setPublishStatus('success');
        setPublishSlug(data.slug); // from now on this story lives at that slug, even if the title changes
        setBaseText(essay);
        setPublishUrl(data.url);
        if (storyFolder) setTimeout(fetchArchiveQueue, 1500);
        handOff(data.url, publishSlug || slugify(pieceTitle));
      } else {
        if (res.status === 401) { setPublishUnlocked(false); localStorage.removeItem('davebalter_pass'); }
        setPublishStatus('error: ' + (data.error || 'publish failed'));
      }
    } catch (err) {
      setPublishStatus('error: ' + err.message);
    }
  };

  return (
    <div className="h-screen flex flex-col">
      <canvas ref={canvasRef} width={1080} height={1080} className="hidden" />

      {/* Header */}
      <div className="py-3 px-6 text-center border-b border-gray-200 shrink-0">
        <h1 className="text-2xl font-semibold tracking-tight" style={{color: '#1a1916'}}>StoryShelf Slides</h1>
        <p className="text-xs" style={{color: '#8a8880'}}>Turn your writing into beautiful carousel slides.</p>
        <p className="text-xs mt-0.5" style={{color: '#a89f8c'}}>
          a free tool by{' '}
          <a
            href="https://davebalter.com"
            target="_blank"
            rel="noopener noreferrer"
            className="underline underline-offset-2 hover:text-[#6b6860] transition-colors"
          >
            Dave Balter — read the stories at davebalter.com →
          </a>
        </p>
      </div>

      {/* Desktop nudge — only shown on small screens, where the split layout is cramped */}
      <div className="sm:hidden shrink-0 px-4 py-2 text-center text-xs border-b" style={{ background: '#fbf6ea', color: '#8a7a4f', borderColor: '#f0e7d0' }}>
        Best on a desktop — the editor and live preview sit side by side.
      </div>

      {/* Split Pane */}
      <div className="flex flex-1 min-h-0">

        {/* LEFT PANE — Editor & Controls */}
        <div className="w-1/2 overflow-y-auto p-6 border-r border-gray-200">

      {/* How it works */}
      <div className="mb-6 p-4 border border-gray-200 rounded-xl bg-gray-50">
        <p className="text-sm font-semibold mb-2" style={{ color: '#1a1916' }}>How it works</p>
        <ol className="space-y-1 text-sm" style={{ color: '#6b6860' }}>
          <li><span className="font-semibold" style={{ color: '#1a1916' }}>1.</span> Write your piece, then paste it into the editor below.</li>
          <li><span className="font-semibold" style={{ color: '#1a1916' }}>2.</span> Break it into slides with <code className="bg-gray-200 px-1 rounded text-xs">///</code> and style the text using the formatting reference.</li>
          <li><span className="font-semibold" style={{ color: '#1a1916' }}>3.</span> Pick a font and give the piece a title.</li>
          <li><span className="font-semibold" style={{ color: '#1a1916' }}>4.</span> Hit <span className="font-semibold" style={{ color: '#1a1916' }}>Generate Slides</span>, then download PNGs for Instagram or a PDF for LinkedIn.</li>
        </ol>
      </div>

      {/* Style Controls */}
      <div className="mb-6 p-5 border border-gray-200 rounded-xl bg-white shadow-sm">
        <div className="grid grid-cols-1 gap-4">
          <div>
            <label className="block text-sm mb-1">Font</label>
            <FontPicker
              value={styles.fontFamily}
              fonts={fonts}
              onChange={font => setStyles({...styles, fontFamily: font})}
            />
          </div>

          {isWatermarkRoute && (
          <div className="flex justify-between items-center">
            <label className="text-sm">Watermark</label>
            <Button
              variant="outline"
              size="sm"
              onClick={() => setShowWatermark(prev => !prev)}
              className="w-32"
            >
              {showWatermark ? 'Hide' : 'Show'}
            </Button>
          </div>
          )}

          <div className="flex justify-between items-center">
            <label className="text-sm">Page Numbers</label>
            <div className="flex items-center space-x-2">
              <Button
                variant="outline"
                size="sm"
                onClick={() => setShowPageNumbers(prev => !prev)}
                className="w-32"
              >
                {showPageNumbers ? 'Hide' : 'Show'}
              </Button>
              {showPageNumbers && (
                <div className="flex items-center space-x-2">
                  <span className="text-xs">Total:</span>
                  <input
                    type="number"
                    value={totalPagesOverride === null ? '' : totalPagesOverride}
                    onChange={e => {
                      const value = e.target.value === '' ? null : parseInt(e.target.value, 10);
                      setTotalPagesOverride(value >= 1 ? value : null);
                    }}
                    placeholder={slides.length}
                    className="w-16 h-8 px-2 border rounded"
                  />
                </div>
              )}
            </div>
          </div>

          <div>
            <label className="block text-sm mb-1">Colors</label>
            <div className="grid grid-cols-4 gap-2">
              <div>
                <label className="block text-xs mb-1">Top Color</label>
                <Input
                  type="color"
                  value={styles.colors.gradientStart}
                  onChange={e => setStyles({
                    ...styles,
                    colors: { ...styles.colors, gradientStart: e.target.value }
                  })}
                  className="h-10"
                />
              </div>
              <div>
                <label className="block text-xs mb-1">Middle Color</label>
                <Input
                  type="color"
                  value={styles.colors.gradientMiddle}
                  onChange={e => setStyles({
                    ...styles,
                    colors: { ...styles.colors, gradientMiddle: e.target.value }
                  })}
                  className="h-10"
                />
              </div>
              <div>
                <label className="block text-xs mb-1">Bottom Color</label>
                <Input
                  type="color"
                  value={styles.colors.gradientEnd}
                  onChange={e => setStyles({
                    ...styles,
                    colors: { ...styles.colors, gradientEnd: e.target.value }
                  })}
                  className="h-10"
                />
              </div>
              <div>
                <label className="block text-xs mb-1">Text Color</label>
                <Input
                  type="color"
                  value={styles.colors.text}
                  onChange={e => setStyles({
                    ...styles,
                    colors: { ...styles.colors, text: e.target.value }
                  })}
                  className="h-10"
                />
              </div>
            </div>

            {publishUnlocked && (
              <div className="mt-2">
                <button
                  onClick={suggestPalettes}
                  disabled={paletteStatus === 'loading'}
                  className="flex items-center gap-1 text-xs text-gray-500 hover:text-blue-500 border border-dashed border-gray-300 hover:border-blue-400 rounded-full px-3 py-1 transition-colors disabled:opacity-50"
                >
                  {paletteStatus === 'loading' ? <Loader2 className="w-3 h-3 animate-spin" /> : null}
                  Suggest Palettes
                </button>
                {paletteStatus.startsWith('error') && (
                  <p className="text-xs text-red-500 mt-1">{paletteStatus.replace('error: ', '')}</p>
                )}
                {suggestedPalettes.length > 0 && (
                  <div className="flex flex-wrap gap-2 mt-2">
                    {suggestedPalettes.map((p, i) => {
                      const derived = derivePalette(p.baseColor, p.textColor);
                      return (
                        <button
                          key={i}
                          onClick={() => setStyles({ ...styles, colors: derived })}
                          className="flex flex-col items-center gap-1 p-1.5 rounded-lg border border-gray-200 hover:border-blue-400 transition-colors"
                          title={p.label}
                        >
                          <div
                            className="w-14 h-14 rounded"
                            style={{ background: `linear-gradient(to bottom, ${derived.gradientStart}, ${derived.gradientMiddle}, ${derived.gradientEnd})` }}
                          />
                          <span className="text-[10px] text-gray-500 max-w-[64px] leading-tight text-center">{p.label}</span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            <div className="mt-2">
              <div
                className="flex items-center gap-2 px-3 py-2 bg-gray-100 rounded text-xs font-mono cursor-pointer hover:bg-gray-200 transition-colors"
                onClick={() => {
                  const text = `Font: ${styles.fontFamily}  Top: ${hexToRgb(styles.colors.gradientStart)}  Mid: ${hexToRgb(styles.colors.gradientMiddle)}  Bot: ${hexToRgb(styles.colors.gradientEnd)}  Text: ${hexToRgb(styles.colors.text)}`;
                  navigator.clipboard.writeText(text);
                }}
                title="Click to copy"
              >
                <span>{styles.fontFamily}</span>
                <span className="text-gray-300">|</span>
                <span className="inline-block w-3 h-3 rounded-sm border" style={{ backgroundColor: styles.colors.gradientStart }}></span>
                {hexToRgb(styles.colors.gradientStart)}
                <span className="inline-block w-3 h-3 rounded-sm border" style={{ backgroundColor: styles.colors.gradientMiddle }}></span>
                {hexToRgb(styles.colors.gradientMiddle)}
                <span className="inline-block w-3 h-3 rounded-sm border" style={{ backgroundColor: styles.colors.gradientEnd }}></span>
                {hexToRgb(styles.colors.gradientEnd)}
                <span className="inline-block w-3 h-3 rounded-sm border" style={{ backgroundColor: styles.colors.text }}></span>
                {hexToRgb(styles.colors.text)}
                <span className="text-gray-400 ml-auto">click to copy</span>
              </div>
              <input
                type="text"
                placeholder="Paste saved settings here to restore"
                className="w-full mt-1 px-3 py-1.5 bg-white border rounded text-xs font-mono"
                onPaste={e => {
                  setTimeout(() => {
                    restoreSettings(e.target.value);
                    e.target.value = '';
                  }, 0);
                }}
              />
            </div>
          </div>
        </div>
      </div>

      {/* Piece Title */}
      <div className="mb-4">
        <label className="block text-sm mb-1">Piece Title</label>
        <Input
          value={pieceTitle}
          onChange={e => setPieceTitle(e.target.value)}
          placeholder="e.g. The Pool Guy — used for download filenames"
          className="max-w-md"
        />
      </div>

      {/* Text Input */}
      <div className="mb-8">
        <div className="flex items-center gap-3 mb-2">
          <Button
            variant={showPlainText ? 'outline' : 'default'}
            size="sm"
            onClick={() => setShowPlainText(false)}
          >
            Markdown
          </Button>
          <Button
            variant={showPlainText ? 'default' : 'outline'}
            size="sm"
            onClick={() => setShowPlainText(true)}
          >
            Plain Text
          </Button>
          {showPlainText && (
            <Button
              variant="outline"
              size="sm"
              onClick={copyPlainText}
            >
              {plainTextCopied ? (
                <><Check className="w-3 h-3 mr-1" />Copied</>
              ) : (
                <><Copy className="w-3 h-3 mr-1" />Copy Plain Text</>
              )}
            </Button>
          )}
          <Button
            variant="outline"
            size="sm"
            onClick={copyForSubstack}
            title="Copy the piece with italics/bold and inline photos, ready to paste into a new Substack draft"
          >
            <Copy className="w-3 h-3 mr-1" />Copy for Substack
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={copyForLinkedin}
            title="Copy the piece as a LinkedIn newsletter article, with photos"
          >
            <Copy className="w-3 h-3 mr-1" />Copy for LinkedIn
          </Button>
          <Button size="sm" onClick={generateSlides}>
            Generate Slides
          </Button>
          {(substackCopied || linkedinCopied) && (
            <span className={`text-xs ${(substackCopied || linkedinCopied).startsWith('error') ? 'text-red-500' : 'text-gray-500'}`}>
              {(substackCopied || linkedinCopied).replace(/^error: /, '')}
            </span>
          )}
        </div>
        {draftRestored ? (
          <div className="mb-2 text-xs" style={{ color: '#8a8880' }}>
            Restored your draft from {draftRestored}.{' '}
            <button onClick={startFresh} className="underline">Start fresh</button>
          </div>
        ) : (essay.trim() || pieceTitle.trim()) ? (
          <div className="mb-2 text-xs" style={{ color: '#b3b0a8' }}>
            Saved as you go.{' '}
            <button onClick={startFresh} className="underline">New story</button>
          </div>
        ) : null}
        {showPlainText ? (
          <pre className="w-full h-64 mb-4 p-3 border rounded-md bg-gray-50 overflow-auto whitespace-pre-wrap text-sm">{getPlainText()}</pre>
        ) : (
          <Textarea
            value={essay}
            onChange={e => {
              // Emptying the box, or pasting over all of it, starts a different story.
              if (!e.target.value.trim() && essay.trim()) forgetStory();
              setEssay(e.target.value);
            }}
            onPaste={e => {
              const t = e.target;
              if (t.value.trim() && t.selectionStart === 0 && t.selectionEnd === t.value.length) forgetStory();
            }}
            className="w-full h-80 mb-4"
            placeholder="Paste your essay here. Use /// to separate slides. Use - for bullets. Use > to indent a line (>> for deeper). Font formatting: *italic*, **bold**, ~strikethrough~, {s} small, {l} large, {x} extra large, {#hexcolor}text{/} for color. Add ^^^ line for extra spacing."
          />
        )}
        <div className="flex items-center gap-4">
          <button
            onClick={loadExample}
            className="text-sm underline underline-offset-2 transition-colors"
            style={{ color: '#8a8880' }}
          >
            or try an example →
          </button>
        </div>
        <div className="mt-4 p-4 border rounded-lg bg-gray-50 text-sm text-gray-600">
          <p className="font-semibold text-gray-700 mb-2">Formatting Reference</p>
          <div className="grid grid-cols-2 gap-x-8 gap-y-1">
            <div><code className="bg-gray-200 px-1 rounded">///</code> — slide break</div>
            <div><code className="bg-gray-200 px-1 rounded">*text*</code> — <em>italic</em></div>
            <div><code className="bg-gray-200 px-1 rounded">**text**</code> — <strong>bold</strong></div>
            <div><code className="bg-gray-200 px-1 rounded">***text***</code> — <strong><em>bold italic</em></strong></div>
            <div><code className="bg-gray-200 px-1 rounded">~text~</code> — <span style={{textDecoration: 'line-through'}}>strikethrough</span></div>
            <div><code className="bg-gray-200 px-1 rounded">- text</code> — bullet point</div>
            <div><code className="bg-gray-200 px-1 rounded">&gt; text</code> — indent (<code className="bg-gray-200 px-1 rounded">&gt;&gt;</code> deeper)</div>
            <div><code className="bg-gray-200 px-1 rounded">^^^</code> — extra vertical spacing</div>
            <div><code className="bg-gray-200 px-1 rounded">{'{s}'}</code> — small text (70%)</div>
            <div><code className="bg-gray-200 px-1 rounded">{'{l}'}</code> — large text (130%)</div>
            <div><code className="bg-gray-200 px-1 rounded">{'{x}'}</code> — extra large text (170%)</div>
            <div><code className="bg-gray-200 px-1 rounded">{'{#e07a5f}text{/}'}</code> — colored text</div>
            <div>blank line — paragraph break</div>
          </div>
        </div>
      </div>

        </div>{/* END LEFT PANE */}

        {/* RIGHT PANE — Slides Preview */}
        <div className="w-1/2 overflow-y-auto p-6">

      {/* Download All & PDF */}
      {slideImages.length > 0 && (
        <div className="mb-6 text-center space-x-4">
          <Button onClick={downloadAll} className="text-base px-6 py-3">
            <Download className="w-5 h-5 mr-2" />
            Download All {slides.length} Slides + Blank
          </Button>
          <Button onClick={createPdf} className="text-base px-6 py-3">
            <FileText className="w-5 h-5 mr-2" />
            Create PDF {Object.keys(insertedImages).length > 0 ? '(with photos)' : ''}
          </Button>
          <Button onClick={exportVertical} disabled={verticalStatus === 'building'} variant="outline" className="text-base px-6 py-3" title="9:16 frames + a reading script for Reels, TikTok and Shorts (CapCut-ready)">
            {verticalStatus === 'building' ? <Loader2 className="w-5 h-5 mr-2 animate-spin" /> : null}
            Vertical 9:16
          </Button>
          {archiveQueue && (
            <Button onClick={sendToPhone} disabled={phoneStatus === 'sending'} variant="outline" className="text-base px-6 py-3">
              {phoneStatus === 'sending' ? <Loader2 className="w-5 h-5 mr-2 animate-spin" /> : <Send className="w-5 h-5 mr-2" />}
              Send to phone
            </Button>
          )}
          {reelPlan && (
            <Button onClick={() => setRec({ state: 'ready' })} variant="outline" className="text-base px-6 py-3" title="Read the story aloud; Claude's Mac turns it into a finished reel">
              Record reel
            </Button>
          )}
          {rec && (rec.state === 'done' || rec.state === 'error') && (
            <p className={`mt-2 text-xs ${rec.state === 'error' ? 'text-red-600' : 'text-gray-500'}`}>{rec.msg}</p>
          )}
          {rec && ['ready', 'recording', 'stopping', 'building'].includes(rec.state) && reelPlan && (
            <div className="fixed inset-0 z-50 flex flex-col items-center justify-center p-8" style={{ background: '#111' , color: '#f2f0ea' }}>
              <div className="text-xs uppercase tracking-widest mb-6" style={{ color: '#9a978d' }}>
                {rec.state === 'ready' && 'Read each frame aloud. Press Space for the next one. Esc cancels.'}
                {rec.state === 'recording' && `Recording · frame ${rec.i + 1} of ${reelPlan.frames.length} · Space = next`}
                {rec.state === 'stopping' && 'Finishing…'}
                {rec.state === 'building' && 'Building your reel on the Mac…'}
              </div>
              <div className="max-w-3xl text-center whitespace-pre-line" style={{ fontSize: '2rem', lineHeight: 1.4, fontFamily: styles.fontFamily }}>
                {rec.state === 'recording' ? (reelPlan.frames[rec.i].kind === 'photo' ? '(photo: pause, then Space)' : reelPlan.frames[rec.i].text)
                  : rec.state === 'ready' ? reelPlan.frames[0].text : ''}
              </div>
              <div className="mt-10 flex gap-3">
                {rec.state === 'ready' && <Button onClick={startReel} className="text-base px-6 py-3">Start recording</Button>}
                {rec.state === 'recording' && <Button onClick={nextReel} className="text-base px-6 py-3">{rec.i + 1 >= reelPlan.frames.length ? 'Finish' : 'Next (Space)'}</Button>}
                {['ready', 'recording'].includes(rec.state) && <Button variant="outline" onClick={() => { recRef.current?.stream.getTracks().forEach((t) => t.stop()); setRec(null); }} className="text-base px-6 py-3">Cancel</Button>}
              </div>
            </div>
          )}
          {verticalStatus && verticalStatus !== 'building' && (
            <p className={`mt-2 text-xs ${verticalStatus.startsWith('error') ? 'text-red-600' : 'text-gray-500'}`}>{verticalStatus.replace(/^error:\s*/, '')}</p>
          )}
          {phoneStatus && phoneStatus !== 'sending' && (
            <p className={`mt-2 text-xs ${phoneStatus.startsWith('error') ? 'text-red-600' : 'text-gray-500'}`}>{phoneStatus.replace(/^error:\s*/, '')}</p>
          )}
        </div>
      )}

      {/* Thank-you card — appears the moment slides are exported (peak gratitude) */}
      {showThanks && slideImages.length > 0 && (
        <div
          className="mb-6 relative p-6 border border-[#e7e1d6] rounded-2xl shadow-sm text-left"
          style={{ background: 'linear-gradient(160deg, #fdfbf7 0%, #f6f1e8 100%)' }}
        >
          <button
            onClick={() => setShowThanks(false)}
            className="absolute top-3 right-3 text-[#b3b0a8] hover:text-[#6b6860] transition-colors"
            aria-label="Dismiss"
          >
            <X className="w-4 h-4" />
          </button>

          <div className="flex items-center gap-2 mb-3">
            <span
              className="inline-flex items-center justify-center w-7 h-7 rounded-full"
              style={{ background: '#1a1916', color: '#f6f1e8' }}
            >
              <PenLine className="w-3.5 h-3.5" />
            </span>
            <span className="text-xs font-medium uppercase tracking-wider" style={{ color: '#a89f8c' }}>
              Slides ready — thank you
            </span>
          </div>

          <p className="text-sm leading-relaxed mb-4" style={{ color: '#5f5c54' }}>
            Oh hello there. I'm Dave. This tool is free, and it'll stay free — no fee, no catch. In lieu
            of payment, maybe you'll read one of my pieces (I publish every Tuesday — mini obsessions
            about life as we know it, or imagine we do).
          </p>

          {/* Featured gateway story (rotates per visit) */}
          <a
            href={featured.url}
            target="_blank"
            rel="noopener noreferrer"
            className="group block p-4 rounded-xl border border-[#ece6da] mb-4 transition-colors hover:border-[#d8cfbd]"
            style={{ background: 'rgba(255,255,255,0.7)' }}
          >
            <span className="block text-[11px] uppercase tracking-wider mb-1" style={{ color: '#a89f8c' }}>
              Start here
            </span>
            <span className="block text-base font-semibold" style={{ color: '#1a1916' }}>
              {featured.title}
            </span>
            <span className="block text-sm mt-0.5 mb-2 leading-snug" style={{ color: '#6b6860' }}>
              {featured.hook}
            </span>
            <span className="inline-flex items-center text-sm font-medium" style={{ color: '#1a1916' }}>
              Read it
              <ArrowUpRight className="w-4 h-4 ml-1 transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
            </span>
          </a>

          {/* Subscribe (primary) + quiet secondary links */}
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            <Button asChild>
              <a href={WRITING.substack} target="_blank" rel="noopener noreferrer">
                Subscribe on Substack
                <ArrowUpRight className="w-4 h-4 ml-2" />
              </a>
            </Button>
            <span className="text-xs" style={{ color: '#a89f8c' }}>
              or find me on{' '}
              <a href={WRITING.medium} target="_blank" rel="noopener noreferrer" className="underline underline-offset-2 hover:text-[#6b6860] transition-colors">Medium</a>
              {' · '}
              <a href={WRITING.instagram} target="_blank" rel="noopener noreferrer" className="underline underline-offset-2 hover:text-[#6b6860] transition-colors">Instagram</a>
            </span>
          </div>
        </div>
      )}

      {/* Slides Preview */}
      <div className="grid grid-cols-1 gap-4">
        {slides.map((slide, index) => (
          <React.Fragment key={`slide-group-${index}`}>
            {/* Insert image zone before this slide */}
            <div className="flex flex-col items-center gap-2">
              {(insertedImages[index] || []).map((img, imgIdx) => (
                <div key={`inserted-${index}-${imgIdx}`} className="relative mx-auto" style={{ maxWidth: '600px' }}>
                  <img src={img} alt={`Inserted before slide ${index + 1}`} className="w-full h-auto rounded-lg border-2 border-dashed border-blue-300" />
                  <button
                    onClick={() => removeInsertedImage(index, imgIdx)}
                    className="absolute top-2 right-2 bg-red-500 text-white rounded-full p-1 hover:bg-red-600"
                  >
                    <X className="w-4 h-4" />
                  </button>
                  <p className="text-xs text-blue-500 text-center mt-1">Inserted photo (PDF only)</p>
                </div>
              ))}
              <div>
                <input
                  type="file"
                  accept="image/*"
                  className="hidden"
                  ref={el => fileInputRefs.current[`before-${index}`] = el}
                  onChange={e => {
                    handleImageInsert(index, e.target.files[0]);
                    e.target.value = '';
                  }}
                />
                <button
                  onClick={() => fileInputRefs.current[`before-${index}`]?.click()}
                  className="flex items-center gap-1 text-xs text-gray-400 hover:text-blue-500 border border-dashed border-gray-300 hover:border-blue-400 rounded-full px-3 py-1 transition-colors"
                >
                  <Plus className="w-3 h-3" /> Insert photo here
                </button>
              </div>
            </div>

            {/* The slide */}
            <div className="relative">
              <div className="mb-4 flex items-center gap-3">
                <select
                  value={styles.slideSpecific[index]?.scale || '1'}
                  onChange={e => {
                    const newSlideSpecific = { ...styles.slideSpecific };
                    newSlideSpecific[index] = { ...newSlideSpecific[index], scale: e.target.value };
                    setStyles({ ...styles, slideSpecific: newSlideSpecific });
                  }}
                  className="p-2 border rounded"
                >
                  <option value="0.8">Small (80%)</option>
                  <option value="0.9">Medium (90%)</option>
                  <option value="1">Default (100%)</option>
                  <option value="1.1">Large (110%)</option>
                </select>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    const newSlideSpecific = { ...styles.slideSpecific };
                    if (newSlideSpecific[index]?.colors) {
                      const { colors, ...rest } = newSlideSpecific[index];
                      newSlideSpecific[index] = rest;
                    } else {
                      newSlideSpecific[index] = {
                        ...newSlideSpecific[index],
                        colors: {
                          gradientStart: styles.colors.gradientStart,
                          gradientMiddle: styles.colors.gradientMiddle,
                          gradientEnd: styles.colors.gradientEnd,
                          text: styles.colors.text,
                        }
                      };
                    }
                    setStyles({ ...styles, slideSpecific: newSlideSpecific });
                  }}
                  className={styles.slideSpecific[index]?.colors ? 'border-blue-400 text-blue-600' : ''}
                >
                  {styles.slideSpecific[index]?.colors ? '✓ Custom Colors' : '+ Custom Colors'}
                </Button>
                {styles.slideSpecific[index]?.colors && (
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      const newSlideSpecific = { ...styles.slideSpecific };
                      const { colors, ...rest } = newSlideSpecific[index];
                      newSlideSpecific[index] = rest;
                      setStyles({ ...styles, slideSpecific: newSlideSpecific });
                    }}
                    className="text-red-500 border-red-300 hover:bg-red-50"
                  >
                    Reset
                  </Button>
                )}
                {styles.slideSpecific[index]?.colors && (
                  <Button
                    variant="outline"
                    size="sm"
                    title="Swap this slide's background and text colors"
                    onClick={() => {
                      const c = styles.slideSpecific[index].colors;
                      const newSlideSpecific = { ...styles.slideSpecific };
                      newSlideSpecific[index] = {
                        ...newSlideSpecific[index],
                        colors: { gradientStart: c.text, gradientMiddle: c.text, gradientEnd: c.text, text: c.gradientMiddle },
                      };
                      setStyles({ ...styles, slideSpecific: newSlideSpecific });
                    }}
                  >
                    ⇄ Flip
                  </Button>
                )}
              </div>
              {styles.slideSpecific[index]?.colors && (
                <div className="mb-4 grid grid-cols-4 gap-2">
                  {[
                    ['gradientStart', 'Top'],
                    ['gradientMiddle', 'Mid'],
                    ['gradientEnd', 'Bot'],
                    ['text', 'Text'],
                  ].map(([key, label]) => {
                    // A color swatch plus a typed hex box: the Mac color wheel makes exact colors hard to hit.
                    const setSlideColor = (value) => {
                      const newSlideSpecific = { ...styles.slideSpecific };
                      newSlideSpecific[index] = {
                        ...newSlideSpecific[index],
                        colors: { ...newSlideSpecific[index].colors, [key]: value }
                      };
                      setStyles({ ...styles, slideSpecific: newSlideSpecific });
                    };
                    return (
                      <div key={key}>
                        <label className="block text-xs mb-1">{label}</label>
                        <Input
                          type="color"
                          value={styles.slideSpecific[index].colors[key]}
                          onChange={e => setSlideColor(e.target.value)}
                          className="h-8"
                        />
                        <Input
                          type="text"
                          aria-label={`${label} color code`}
                          defaultValue={styles.slideSpecific[index].colors[key]}
                          key={styles.slideSpecific[index].colors[key]}
                          onBlur={e => {
                            const v = e.target.value.trim().replace(/^([0-9a-f]{6})$/i, '#$1');
                            if (/^#[0-9a-f]{6}$/i.test(v)) setSlideColor(v.toLowerCase());
                            else e.target.value = styles.slideSpecific[index].colors[key];
                          }}
                          onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur(); }}
                          className="h-7 mt-1 text-xs font-mono px-1"
                        />
                      </div>
                    );
                  })}
                </div>
              )}

              <div className="relative mx-auto" style={{ maxWidth: '600px' }}>
                {slideImages[index] ? (
                  <img
                    src={slideImages[index]}
                    alt={`Slide ${index + 1}`}
                    className="w-full h-auto rounded-lg"
                  />
                ) : (
                  <div className="w-full aspect-square bg-gray-200 rounded-lg flex items-center justify-center">
                    Rendering...
                  </div>
                )}
              </div>

              <div className="mt-4 text-center space-x-3">
                <Button
                  variant="outline"
                  onClick={() => {
                    if (slideImages[index]) {
                      setPreview({ show: true, image: slideImages[index] });
                    }
                  }}
                >
                  <Maximize2 className="w-4 h-4 mr-2" />
                  Full Size
                </Button>
                <Button
                  onClick={() => {
                    if (slideImages[index]) {
                      downloadSlide(slideImages[index], index);
                    }
                  }}
                >
                  <Download className="w-4 h-4 mr-2" />
                  Download Slide {index + 1}
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setMadeWithSlides(prev => ({...prev, [index]: !prev[index]}))}
                  className={madeWithSlides[index] ? 'border-green-400 text-green-600' : ''}
                >
                  {madeWithSlides[index] ? '✓ mystoryshelf.com' : '+ mystoryshelf.com'}
                </Button>
              </div>
            </div>
          </React.Fragment>
        ))}

        {/* Insert image zone after last slide */}
        {slides.length > 0 && (
          <div className="flex flex-col items-center gap-2">
            {(insertedImages[slides.length] || []).map((img, imgIdx) => (
              <div key={`inserted-end-${imgIdx}`} className="relative mx-auto" style={{ maxWidth: '600px' }}>
                <img src={img} alt="Inserted after last slide" className="w-full h-auto rounded-lg border-2 border-dashed border-blue-300" />
                <button
                  onClick={() => removeInsertedImage(slides.length, imgIdx)}
                  className="absolute top-2 right-2 bg-red-500 text-white rounded-full p-1 hover:bg-red-600"
                >
                  <X className="w-4 h-4" />
                </button>
                <p className="text-xs text-blue-500 text-center mt-1">Inserted photo (PDF only)</p>
              </div>
            ))}
            <div>
              <input
                type="file"
                accept="image/*"
                className="hidden"
                ref={el => fileInputRefs.current[`after-last`] = el}
                onChange={e => {
                  handleImageInsert(slides.length, e.target.files[0]);
                  e.target.value = '';
                }}
              />
              <button
                onClick={() => fileInputRefs.current[`after-last`]?.click()}
                className="flex items-center gap-1 text-xs text-gray-400 hover:text-blue-500 border border-dashed border-gray-300 hover:border-blue-400 rounded-full px-3 py-1 transition-colors"
              >
                <Plus className="w-3 h-3" /> Insert photo here
              </button>
            </div>
          </div>
        )}

        {/* Blank Background Slide */}
        {slideImages.length > slides.length && (
          <div className="relative">
            <div className="relative mx-auto" style={{ maxWidth: '600px' }}>
              <img
                src={slideImages[slides.length]}
                alt="Blank background"
                className="w-full h-auto rounded-lg"
              />
            </div>
            <div className="mt-4 text-center space-x-3">
              <p className="text-sm text-gray-500 mb-2">Blank Background</p>
              <Button
                onClick={() => {
                  const link = document.createElement('a');
                  const prefix = pieceTitle.trim() ? slugify(pieceTitle) : 'slide';
                  link.download = `${prefix}-blank.png`;
                  link.href = slideImages[slides.length];
                  link.click();
                }}
              >
                <Download className="w-4 h-4 mr-2" />
                Download Blank
              </Button>
            </div>
          </div>
        )}
      </div>


      {/* Publish to davebalter.com — hidden from the public (needs ?publish in the URL, or a prior unlock) */}
      {(new URLSearchParams(window.location.search).has('publish') || publishUnlocked) && (
        <div className="mt-4 p-5 border border-gray-200 rounded-xl bg-white shadow-sm">
          <h3 className="text-lg font-semibold mb-2" style={{ color: '#1a1916' }}>Publish to davebalter.com</h3>
          {!publishUnlocked ? (
            <div>
              <p className="text-sm mb-3" style={{ color: '#8a8880' }}>Private — for the site owner. Enter the passphrase to enable publishing.</p>
              <div className="flex gap-2 max-w-sm">
                <Input
                  type="password"
                  value={publishPass}
                  onChange={e => setPublishPass(e.target.value)}
                  onKeyDown={e => { if (e.key === 'Enter') unlockPublish(); }}
                  placeholder="Passphrase"
                />
                <Button variant="outline" onClick={unlockPublish}>Unlock</Button>
              </div>
            </div>
          ) : (
            <div>
              {/* Archive: the unpublished slide-stories, served from Dave's Mac */}
              {archiveQueue && (
                <div className="mb-4 pb-4 border-b border-gray-100">
                  <div className="flex items-baseline justify-between mb-2 gap-3">
                    <label className="text-xs font-medium" style={{ color: '#6b6860' }}>From the archive — {archiveQueue.length} stories still to place, oldest first</label>
                    <span className="flex gap-3 shrink-0">
                      <button onClick={openCatalog} className="text-xs underline font-medium" style={{ color: '#1a1916' }}>Catalog</button>
                      <button onClick={fetchArchiveQueue} className="text-xs underline" style={{ color: '#b3b0a8' }}>refresh</button>
                    </span>
                  </div>
                  <div className="space-y-1">
                    {(archiveShowAll ? archiveQueue : archiveQueue.slice(0, 6)).map(q => (
                      <div key={q.folder} className={`flex items-center gap-3 text-sm px-2 py-1 rounded ${storyFolder === q.folder ? 'bg-amber-50' : ''}`}>
                        <span className="w-24 shrink-0 text-xs" style={{ color: '#8a8880' }}>{q.date || 'no date'}</span>
                        <span className="flex-1 truncate" style={{ color: '#1a1916' }}>
                          {q.substack || q.title || <span style={{ color: '#b3b0a8' }}>untitled</span>}
                          <span className="text-xs ml-2" style={{ color: '#b3b0a8' }}>{q.folder} · {q.slides} slides{q.substack ? ' · already on Substack' : ''}</span>
                        </span>
                        <Button size="sm" variant="outline" onClick={() => loadArchiveStory(q.folder)}>Load</Button>
                      </div>
                    ))}
                  </div>
                  {archiveQueue.length > 6 && (
                    <button onClick={() => setArchiveShowAll(v => !v)} className="mt-1 text-xs underline" style={{ color: '#8a8880' }}>
                      {archiveShowAll ? 'show fewer' : `show all ${archiveQueue.length}`}
                    </button>
                  )}
                  {archiveStatus && (
                    <p className={`mt-2 text-xs ${archiveStatus.startsWith('error') ? 'text-red-600' : ''}`} style={archiveStatus.startsWith('error') ? {} : { color: '#8a8880' }}>
                      {archiveStatus.replace(/^error:\s*/, '')}
                    </p>
                  )}

                  {archiveStory && storyFolder === archiveStory.folder && (
                    <div className="mt-3 p-3 rounded-md bg-gray-50 border">
                      <p className="text-xs mb-2" style={{ color: '#6b6860' }}>
                        Loaded <span className="font-medium">{archiveStory.folder}</span>
                        {archiveStory.substack && <> — already on Substack as “{archiveStory.substack}”, so it won’t need importing</>}.
                        {' '}Pick a Category, check the text against your originals, then Generate Slides and Publish.
                      </p>
                      {archiveStyleStatus && <p className="text-xs mb-2" style={{ color: '#6b6860' }}>{archiveStyleStatus}</p>}
                      {archiveStory.slides.length > 0 && (
                        <details open>
                          <summary className="text-xs cursor-pointer" style={{ color: '#8a8880' }}>Your original slides ({archiveStory.slides.filter((x) => !x.alt).length}{archiveStory.slides.some((x) => x.alt) ? ', plus alternate takes to choose from' : ''})</summary>
                          <div className="mt-2 grid grid-cols-4 gap-2">
                            {archiveStory.slides.map((sl, i) => (
                              <button key={sl.file} onClick={() => setPreview({ show: true, image: sl.img })} className="text-left">
                                <img src={sl.img} alt={`original ${i + 1}`} className="w-full aspect-square object-cover rounded border" />
                                <span className="text-[10px]" style={{ color: sl.alt ? '#b07a1e' : '#b3b0a8' }}>
                                  {sl.alt ? `alt take of slide ${sl.alt}` : archiveStory.slides.slice(0, i + 1).filter((x) => !x.alt).length} · {sl.file}
                                </span>
                              </button>
                            ))}
                          </div>
                        </details>
                      )}
                      {archiveStory.photos.length > 0 && (
                        <details open className="mt-3">
                          <summary className="text-xs cursor-pointer" style={{ color: '#8a8880' }}>Photos in the folder ({archiveStory.photos.length}) — choose where each goes (0 = cover)</summary>
                          <div className="mt-2 space-y-2">
                            {archiveStory.photos.map(ph => (
                              <div key={ph.file} className="flex items-center gap-3">
                                {ph.img ? <img src={ph.img} alt="" className="w-12 h-12 object-cover rounded border" /> : <div className="w-12 h-12 rounded border bg-white" />}
                                <span className="flex-1 text-xs truncate" style={{ color: '#6b6860' }}>{ph.file}</span>
                                <Input type="number" min="0" placeholder="after slide" value={photoSpot[ph.file] || ''} onChange={e => setPhotoSpot(prev => ({ ...prev, [ph.file]: e.target.value }))} onKeyDown={e => { if (e.key === 'Enter') placeArchivePhoto(ph); }} className="w-28 h-8 text-xs" />
                                <Button size="sm" variant="outline" onClick={() => placeArchivePhoto(ph)} disabled={!ph.img}>Add</Button>
                              </div>
                            ))}
                          </div>
                        </details>
                      )}
                    </div>
                  )}
                </div>
              )}

              {/* Edit an existing story: pull it back into the editor */}
              <div className="mb-4 pb-4 border-b border-gray-100">
                <label className="block text-xs mb-1" style={{ color: '#8a8880' }}>Edit an existing story — paste its slug or davebalter.com link</label>
                <div className="flex gap-2 max-w-lg">
                  <Input
                    value={importSlug}
                    onChange={e => setImportSlug(e.target.value)}
                    onKeyDown={e => { if (e.key === 'Enter') importFromDavebalter(); }}
                    placeholder="the-hand   (or  https://davebalter.com/?essay=the-hand)"
                  />
                  <Button variant="outline" onClick={importFromDavebalter} disabled={importStatus === 'loading'}>
                    {importStatus === 'loading' ? (<><Loader2 className="w-4 h-4 mr-2 animate-spin" />Loading…</>) : 'Load'}
                  </Button>
                </div>
                {importStatus === 'loading' && <p className="mt-2 text-xs" style={{ color: '#8a8880' }}>Pulling text, colors, font and photos…</p>}
                {importStatus.startsWith('loaded') && <p className="mt-2 text-xs text-green-600">{importStatus}</p>}
                {importStatus.startsWith('error') && <p className="mt-2 text-xs text-red-600">{importStatus.replace(/^error:\s*/, '')}</p>}
              </div>

              <p className="text-sm mb-4" style={{ color: '#8a8880' }}>
                Publishes this piece (text, colors, font, and inserted photos) to davebalter.com.
                Uses the <span className="font-medium">Piece Title</span> above for the title and URL.
                {publishSlug && <span className="block mt-1 text-amber-600">Editing <span className="font-medium">{publishSlug}</span> — publishing will update that story (same URL).{' '}<button onClick={() => { setPublishSlug(''); setStoryId(newStoryId()); setBaseText(''); }} className="underline">publish as a new story instead</button></span>}
              </p>
              <div className="flex flex-wrap items-end gap-4 mb-4">
                <div>
                  <label className="block text-xs mb-1" style={{ color: '#8a8880' }}>Publish date</label>
                  <Input type="date" value={publishDate} onChange={e => setPublishDate(e.target.value)} className="w-44" />
                </div>
                <div>
                  <label className="block text-xs mb-1" style={{ color: '#8a8880' }}>Likes (optional, for “Most loved”)</label>
                  <Input type="number" value={publishEngagement} onChange={e => setPublishEngagement(e.target.value)} placeholder="0" className="w-32" />
                </div>
                <div>
                  <label className="block text-xs mb-1" style={{ color: '#8a8880' }}>Category (pick or type a new one)</label>
                  <Input list="davebalter-categories" value={publishCategory} onChange={e => setPublishCategory(e.target.value)} placeholder="e.g. Work & Money" className="w-52" />
                  <datalist id="davebalter-categories">
                    {CATEGORIES.map(c => <option key={c} value={c} />)}
                  </datalist>
                </div>
              </div>
              <div className="flex items-center gap-3">
                <Button
                  onClick={() => publishToDavebalter(false)}
                  disabled={publishStatus === 'publishing' || !pieceTitle.trim() || !publishCategory.trim()}
                  style={{ background: '#1a1916', color: 'white' }}
                  className="hover:opacity-90"
                >
                  {publishStatus === 'publishing'
                    ? (<><Loader2 className="w-4 h-4 mr-2 animate-spin" />Publishing…</>)
                    : (<><Send className="w-4 h-4 mr-2" />Publish to davebalter.com</>)}
                </Button>
                <button
                  onClick={() => { localStorage.removeItem('davebalter_pass'); setPublishUnlocked(false); setPublishPass(''); }}
                  className="text-xs underline"
                  style={{ color: '#b3b0a8' }}
                >
                  lock
                </button>
              </div>
              {prepubIssues && prepubIssues.length > 0 && (
                <div className="mt-3 p-3 rounded-md border border-amber-200 bg-amber-50 text-sm">
                  <p className="font-medium text-amber-800 mb-1">Worth a look before publishing:</p>
                  <ul className="list-disc ml-5 text-amber-800 space-y-0.5">
                    {prepubIssues.map((x, i) => <li key={i}>{x}</li>)}
                  </ul>
                  <div className="mt-2 flex gap-3">
                    <Button size="sm" variant="outline" onClick={() => setPrepubIssues(null)}>Fix first</Button>
                    <Button size="sm" onClick={() => publishToDavebalter(true)} style={{ background: '#1a1916', color: 'white' }}>Publish anyway</Button>
                  </div>
                </div>
              )}
              {!pieceTitle.trim() && (
                <p className="mt-2 text-xs text-amber-600">Add a Piece Title above first — it becomes the essay title and URL.</p>
              )}
              {pieceTitle.trim() && !publishCategory.trim() && (
                <p className="mt-2 text-xs text-amber-600">Pick a Category above — every story needs one so it shows in the right filter.</p>
              )}
              {publishStatus === 'success' && (
                <p className="mt-3 text-sm text-green-600">
                  Published! It’ll be live in a minute.{' '}
                  {publishUrl && <a href={publishUrl} target="_blank" rel="noopener noreferrer" className="underline">View it</a>}
                </p>
              )}
              {publishStatus.startsWith('error') && (
                <p className="mt-3 text-sm text-red-600">{publishStatus.replace(/^error:\s*/, '')}</p>
              )}
              {handoffStatus && handoffStatus !== 'sending' && (
                <p className={`mt-1 text-xs ${handoffStatus.startsWith('error') ? 'text-red-500' : 'text-gray-500'}`}>{handoffStatus.replace(/^error:\s*/, 'handoff failed: ')}</p>
              )}

              {/* Write the posts: the week's surrounding copy, drafted in Dave's voice */}
              <div className="mt-6 pt-4 border-t border-gray-100">
                <div className="flex items-center gap-3">
                  <Button variant="outline" onClick={writePosts} disabled={postsStatus === 'loading'}>
                    {postsStatus === 'loading'
                      ? (<><Loader2 className="w-4 h-4 mr-2 animate-spin" />Writing…</>)
                      : (<><PenLine className="w-4 h-4 mr-2" />Write the posts</>)}
                  </Button>
                  <span className="text-xs" style={{ color: '#8a8880' }}>LinkedIn post · first comment · Instagram caption · Substack subtitle · newsletter share</span>
                </div>
                {postsStatus.startsWith('error') && <p className="mt-2 text-sm text-red-600">{postsStatus.replace(/^error:\s*/, '')}</p>}
                {posts && (
                  <div className="mt-4 space-y-3">
                    {[
                      ...(posts.linkedin_posts || []).map((v, i) => [`li${i}`, `LinkedIn carousel post — option ${String.fromCharCode(65 + i)}`, v]),
                      ['comment', 'LinkedIn first comment (post right after the carousel goes live)', posts.linkedin_first_comment],
                      ['ig', 'Instagram caption', posts.instagram_caption],
                      ['subtitle', 'Substack subtitle', posts.substack_subtitle],
                      ['share', 'LinkedIn newsletter — “tell your network” line', posts.newsletter_share],
                    ].filter(([, , v]) => v).map(([key, label, value]) => (
                      <div key={key} className="p-3 border rounded-md bg-gray-50">
                        <div className="flex items-center justify-between mb-1">
                          <span className="text-xs font-medium" style={{ color: '#6b6860' }}>{label}</span>
                          <button onClick={() => copyPost(key, value)} className="text-xs underline" style={{ color: '#8a8880' }}>
                            {postCopied === key ? 'copied' : 'copy'}
                          </button>
                        </div>
                        <p className="text-sm whitespace-pre-wrap" style={{ color: '#1a1916' }}>{value}</p>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      )}

        </div>{/* END RIGHT PANE */}

      </div>{/* END Split Pane */}

      {/* Minimal footer — ambient links for anyone who leaves without exporting */}
      <footer className="shrink-0 py-2 px-6 text-center border-t border-gray-100">
        <p className="text-xs" style={{ color: '#b3b0a8' }}>
          Dave Balter
          {' · '}
          <a href={WRITING.substack} target="_blank" rel="noopener noreferrer" className="underline underline-offset-2 hover:text-[#6b6860] transition-colors">Substack</a>
          {' · '}
          <a href={WRITING.medium} target="_blank" rel="noopener noreferrer" className="underline underline-offset-2 hover:text-[#6b6860] transition-colors">Medium</a>
          {' · '}
          <a href={WRITING.instagram} target="_blank" rel="noopener noreferrer" className="underline underline-offset-2 hover:text-[#6b6860] transition-colors">Instagram</a>
        </p>
      </footer>

      {/* Preview Modal */}
      <Dialog open={catalogOpen} onOpenChange={setCatalogOpen}>
        <DialogContent className="max-w-6xl w-[95vw] max-h-[88vh] overflow-hidden flex flex-col">
          <DialogHeader>
            <DialogTitle>Mostly True Stories — Catalog</DialogTitle>
            <DialogDescription>
              {catalog
                ? `${catalog.rows.length} stories · ${catalog.siteCount} on davebalter.com · ${catalog.substackCount} on Substack · ${catalog.queueCount} in the archive queue`
                : 'Every story across the site, Substack and the archive.'}
            </DialogDescription>
          </DialogHeader>
          {catalogStatus === 'loading' && <p className="text-sm" style={{ color: '#8a8880' }}><Loader2 className="w-4 h-4 mr-2 inline animate-spin" />Reading the site, the archive and Substack…</p>}
          {catalogStatus.startsWith('error') && <p className="text-sm text-red-600">{catalogStatus.replace(/^error:\s*/, '')}</p>}
          {catalog && (
            <>
              <div className="flex flex-wrap items-center gap-2 mb-2">
                {[['all', 'All'], ['nosub', 'Not on Substack'], ['nosite', 'Not on the site'], ['tag', 'Tag / category issues'], ['scheduled', 'Scheduled'], ['later', 'Look later']].map(([k, label]) => {
                  const n = k === 'all' ? catalog.rows.length : catalog.rows.filter(r =>
                    k === 'later' ? !!r.later : k === 'nosub' ? r.site && !r.substack : k === 'nosite' ? !r.site && !r.substackOnly && !r.later : k === 'scheduled' ? r.site === 'scheduled'
                      : r.site && ((r.substack && r.category && !r.tags.includes(r.category)) || !r.category)).length;
                  return (
                    <Button key={k} size="sm" variant={catalogFilter === k ? 'default' : 'outline'} onClick={() => setCatalogFilter(k)}>
                      {label} · {n}
                    </Button>
                  );
                })}
                <Input value={catalogSearch} onChange={e => setCatalogSearch(e.target.value)} placeholder="search title or folder" className="w-56 h-8 ml-auto" />
                <button onClick={openCatalog} className="text-xs underline" style={{ color: '#8a8880' }}>refresh</button>
              </div>
              <div className="overflow-auto border rounded-md">
                <table className="w-full text-sm">
                  <thead className="sticky top-0 bg-gray-50 text-xs" style={{ color: '#6b6860' }}>
                    <tr>
                      <th className="text-left p-2">Story</th><th className="text-left p-2">Date</th><th className="text-left p-2">Category</th>
                      <th className="text-left p-2">Site</th><th className="text-left p-2">Substack</th><th className="text-left p-2">Photos</th>
                      <th className="text-left p-2">Needs</th><th className="p-2"></th>
                    </tr>
                  </thead>
                  <tbody>
                    {catalogRows().map((r, i) => {
                      const flags = catalogFlags(r);
                      return (
                        <tr key={(r.siteSlug || r.substackSlug || r.folder || '') + i} className="border-t align-top">
                          <td className="p-2" style={{ color: '#1a1916' }}>
                            {r.title}
                            {r.substack && r.substack !== r.title && <span className="block text-xs" style={{ color: '#8a8880' }}>Substack: {r.substack}</span>}
                            {r.folder && <span className="block text-[11px]" style={{ color: '#b3b0a8' }}>{r.folder}</span>}
                          </td>
                          <td className="p-2 whitespace-nowrap text-xs" style={{ color: '#6b6860' }}>{r.date}</td>
                          <td className="p-2 text-xs" style={{ color: '#6b6860' }}>{r.category || (r.tags[0] ? <span style={{ color: '#b3b0a8' }}>{r.tags[0]} (tag)</span> : '—')}</td>
                          <td className="p-2 text-xs">
                            {r.site === 'live' ? <a href={`https://davebalter.com/?essay=${r.siteSlug}`} target="_blank" rel="noopener noreferrer" className="text-green-700 underline">live</a>
                              : r.site === 'scheduled' ? <span className="text-amber-700">scheduled</span> : <span style={{ color: '#b3b0a8' }}>—</span>}
                          </td>
                          <td className="p-2 text-xs">
                            {r.substackSlug ? <a href={`https://drclot.substack.com/p/${r.substackSlug}`} target="_blank" rel="noopener noreferrer" className="text-green-700 underline">yes</a> : <span style={{ color: '#b3b0a8' }}>—</span>}
                            {r.tags.length > 0 && <span className="block text-[11px]" style={{ color: '#b3b0a8' }}>{r.tags.join(', ')}</span>}
                          </td>
                          <td className="p-2 text-xs" style={{ color: '#6b6860' }}>{r.site ? r.photos : ''}</td>
                          <td className="p-2 text-xs text-amber-700">{r.substackOnly ? <span style={{ color: '#b3b0a8' }}>Substack only, by choice</span> : r.later ? <span className="text-blue-700">look later — {r.later}</span> : flags.filter(Boolean).join(' · ')}</td>
                          <td className="p-2 whitespace-nowrap">
                            {r.siteSlug
                              ? <Button size="sm" variant="outline" onClick={() => { setCatalogOpen(false); importFromDavebalter(r.siteSlug); }}>Edit</Button>
                              : r.queued && r.folder
                                ? <Button size="sm" variant="outline" onClick={() => { setCatalogOpen(false); loadArchiveStory(r.folder); }}>Load</Button>
                                : null}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </DialogContent>
      </Dialog>

      <Dialog open={preview.show} onOpenChange={show => setPreview({ ...preview, show })}>
        <DialogContent className="max-w-4xl">
          <DialogHeader>
            <DialogTitle>Preview Image</DialogTitle>
            <DialogDescription>
              Right-click the image and select "Save Image As..." to download
            </DialogDescription>
          </DialogHeader>
          {preview.image && (
            <div className="mt-4">
              <img
                src={preview.image}
                alt="Slide preview"
                className="w-full h-auto"
              />
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
