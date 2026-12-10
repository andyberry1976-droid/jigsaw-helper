'use client';

import Link from 'next/link';
import { useEffect, useMemo, useRef, useState } from 'react';
import { computeGrid, loadImage, type GridSize } from '@/lib/splitImage';
import { splitIntoJigsawPieces, type JigsawPiece } from '@/lib/jigsawShapes';

const PRESETS = [12, 24, 48, 100, 200, 300, 500];
const MIN_PIECES = 1;
const MAX_PIECES = 1000;

interface SplitResult {
  grid: GridSize;
  pieces: JigsawPiece[];
  previewDataUrl: string;
  imageWidth: number;
  imageHeight: number;
}

function shuffleArray<T>(items: T[]): T[] {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

// Small seeded PRNG (mulberry32) so "New random shapes" gives a fresh but stable layout.
function seededRandom(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export default function SplitPage() {
  const [file, setFile] = useState<File | null>(null);
  const [imageUrl, setImageUrl] = useState<string | null>(null);
  const [fileName, setFileName] = useState<string | null>(null);
  const [pieceCount, setPieceCount] = useState<number>(24);
  const [countInput, setCountInput] = useState<string>('24');
  const [result, setResult] = useState<SplitResult | null>(null);
  const [processing, setProcessing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [shuffled, setShuffled] = useState(false);
  const [shuffleSeed, setShuffleSeed] = useState(0);
  const [showPreview, setShowPreview] = useState(true);
  const [shapeSeed, setShapeSeed] = useState(1);
  const runId = useRef(0);

  // Create an object URL for the uploaded file and revoke it when the file is
  // replaced or the page unmounts (creating it inside the effect keeps it valid
  // under React Strict Mode's double-invoked effects).
  useEffect(() => {
    if (!file) {
      setImageUrl(null);
      return;
    }
    const url = URL.createObjectURL(file);
    setImageUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  const handleUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const picked = e.target.files?.[0];
    if (!picked) return;
    setFile(picked);
    setFileName(picked.name);
    setError(null);
  };

  const applyCount = (value: number) => {
    const clamped = Math.min(MAX_PIECES, Math.max(MIN_PIECES, Math.round(value)));
    setPieceCount(clamped);
    setCountInput(String(clamped));
  };

  const handleCountInput = (e: React.ChangeEvent<HTMLInputElement>) => {
    const raw = e.target.value;
    setCountInput(raw);
    const parsed = Number(raw);
    if (raw.trim() !== '' && Number.isFinite(parsed) && parsed >= MIN_PIECES && parsed <= MAX_PIECES) {
      setPieceCount(Math.round(parsed));
    }
  };

  // Split into interlocking jigsaw pieces whenever the image, piece count or shape seed changes.
  useEffect(() => {
    if (!imageUrl) {
      setResult(null);
      return;
    }
    const id = ++runId.current;
    setProcessing(true);
    setError(null);
    loadImage(imageUrl)
      .then((img) => {
        if (id !== runId.current) return;
        const w = img.naturalWidth || img.width;
        const h = img.naturalHeight || img.height;
        const grid = computeGrid(pieceCount, w, h);
        const { pieces, previewDataUrl } = splitIntoJigsawPieces(img, grid.rows, grid.cols, {
          random: seededRandom(shapeSeed),
        });
        setResult({ grid, pieces, previewDataUrl, imageWidth: w, imageHeight: h });
      })
      .catch((err: unknown) => {
        if (id !== runId.current) return;
        setResult(null);
        setError(err instanceof Error ? err.message : 'Something went wrong while splitting the image.');
      })
      .finally(() => {
        if (id === runId.current) setProcessing(false);
      });
  }, [imageUrl, pieceCount, shapeSeed]);

  const displayedPieces = useMemo(() => {
    if (!result) return [];
    return shuffled ? shuffleArray(result.pieces) : result.pieces;
    // shuffleSeed lets the user reshuffle
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [result, shuffled, shuffleSeed]);

  const presetForSlider = PRESETS.reduce(
    (best, p) => (Math.abs(p - pieceCount) < Math.abs(best - pieceCount) ? p : best),
    PRESETS[0]
  );

  return (
    <main style={{ padding: '2rem', maxWidth: 1000, margin: '0 auto' }}>
      <p style={{ marginTop: 0 }}>
        <Link href="/" style={{ color: '#0366d6' }}>
          &larr; Back to Jigsaw Helper
        </Link>
      </p>
      <h1>Image Splitter</h1>
      <p>
        Upload an image and choose how many interlocking jigsaw pieces to break it into. Each piece is a
        transparent PNG you can download.
      </p>

      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '1.5rem', alignItems: 'flex-start' }}>
        <div>
          <label htmlFor="split-file" style={{ display: 'block', fontWeight: 600, marginBottom: '0.4rem' }}>
            Image
          </label>
          <input id="split-file" type="file" accept="image/*" onChange={handleUpload} />
          {fileName && <p style={{ color: '#666', fontSize: '0.9rem', margin: '0.4rem 0 0' }}>{fileName}</p>}
        </div>

        <div style={{ minWidth: 280 }}>
          <label htmlFor="split-count" style={{ display: 'block', fontWeight: 600, marginBottom: '0.4rem' }}>
            Number of pieces: {pieceCount}
          </label>
          <select
            value={PRESETS.includes(pieceCount) ? pieceCount : ''}
            onChange={(e) => applyCount(Number(e.target.value))}
            aria-label="Preset piece count"
            style={{ marginRight: '0.5rem', padding: '0.25rem' }}
          >
            {!PRESETS.includes(pieceCount) && <option value="">Custom</option>}
            {PRESETS.map((p) => (
              <option key={p} value={p}>
                {p} pieces
              </option>
            ))}
          </select>
          <input
            id="split-count"
            type="number"
            min={MIN_PIECES}
            max={MAX_PIECES}
            value={countInput}
            onChange={handleCountInput}
            onBlur={() => applyCount(Number(countInput) || pieceCount)}
            style={{ width: 80, padding: '0.25rem' }}
          />
          <input
            type="range"
            min={0}
            max={PRESETS.length - 1}
            step={1}
            value={PRESETS.indexOf(presetForSlider)}
            onChange={(e) => applyCount(PRESETS[Number(e.target.value)])}
            aria-label="Preset piece count slider"
            style={{ display: 'block', width: '100%', marginTop: '0.6rem' }}
          />
        </div>
      </div>

      {imageUrl && (
        <div style={{ marginTop: '1.5rem' }}>
          {/* eslint-disable-next-line @next/next/no-img-element -- local object URL preview */}
          <img
            src={imageUrl}
            alt="Uploaded image"
            style={{ maxWidth: '100%', maxHeight: 300, border: '1px solid #ccc' }}
          />
        </div>
      )}

      {processing && <p style={{ color: '#666' }}>Cutting jigsaw pieces&hellip;</p>}
      {error && <p style={{ color: '#b00020' }}>{error}</p>}

      {result && !processing && (
        <section style={{ marginTop: '1.5rem' }}>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '1rem', alignItems: 'center' }}>
            <p style={{ margin: 0 }}>
              Grid: <strong>{result.grid.rows} rows &times; {result.grid.cols} cols</strong> ={' '}
              <strong>{result.grid.count} pieces</strong>
              {result.grid.count !== pieceCount && <> (requested {pieceCount})</>}
              <span style={{ color: '#666' }}>
                {' '}
                &middot; image {result.imageWidth} &times; {result.imageHeight}px
              </span>
            </p>
            <label style={{ display: 'flex', alignItems: 'center', gap: '0.3rem' }}>
              <input type="checkbox" checked={shuffled} onChange={(e) => setShuffled(e.target.checked)} />
              Shuffle
            </label>
            {shuffled && (
              <button type="button" onClick={() => setShuffleSeed((s) => s + 1)}>
                Reshuffle
              </button>
            )}
            <label style={{ display: 'flex', alignItems: 'center', gap: '0.3rem' }}>
              <input type="checkbox" checked={showPreview} onChange={(e) => setShowPreview(e.target.checked)} />
              Assembled preview
            </label>
            <button type="button" onClick={() => setShapeSeed((s) => s + 1)}>
              New random shapes
            </button>
          </div>

          {showPreview && (
            <figure style={{ margin: '1rem 0 0' }}>
              {/* eslint-disable-next-line @next/next/no-img-element -- canvas data URL */}
              <img
                src={result.previewDataUrl}
                alt="Assembled preview with jigsaw piece outlines"
                style={{ display: 'block', maxWidth: '100%', border: '1px solid #ccc' }}
              />
              <figcaption style={{ color: '#666', fontSize: '0.85rem', marginTop: '0.3rem' }}>
                Assembled preview: interlocking piece outlines over the full image.
              </figcaption>
            </figure>
          )}

          {/*
            TODO: refine shapes - vary knob styles and add slight waviness to the
            straight runs. Each piece already records its edge types (top / right /
            bottom / left: EdgeType 'flat' | 'tab' | 'blank' from
            lib/pieceAnalysis.ts) for the matching engine.
          */}
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: shuffled
                ? 'repeat(auto-fill, minmax(120px, 1fr))'
                : 'repeat(' + result.grid.cols + ', minmax(0, 1fr))',
              gap: '0.75rem',
              marginTop: '1rem',
            }}
          >
            {displayedPieces.map((piece) => {
              const r = piece.row + 1;
              const c = piece.col + 1;
              const name = 'piece-r' + r + '-c' + c + '.png';
              const e = piece.edges;
              return (
                <figure
                  key={piece.row + '-' + piece.col}
                  style={{
                    margin: 0,
                    textAlign: 'center',
                    border: '1px solid #eee',
                    padding: '0.25rem',
                    background: 'repeating-conic-gradient(#f3f3f3 0% 25%, #ffffff 0% 50%) 50% / 16px 16px',
                  }}
                >
                  {/* eslint-disable-next-line @next/next/no-img-element -- canvas data URL */}
                  <img
                    src={piece.dataUrl}
                    alt={'Piece row ' + r + ', column ' + c}
                    title={'Edges - top: ' + e.top + ', right: ' + e.right + ', bottom: ' + e.bottom + ', left: ' + e.left}
                    style={{ display: 'block', width: '100%', height: 'auto' }}
                  />
                  <figcaption style={{ fontSize: '0.75rem', marginTop: '0.2rem' }}>
                    <a href={piece.dataUrl} download={name} style={{ color: '#0366d6' }}>
                      {'r' + r + ' c' + c + ' '}Download
                    </a>
                  </figcaption>
                </figure>
              );
            })}
          </div>
        </section>
      )}
    </main>
  );
}
