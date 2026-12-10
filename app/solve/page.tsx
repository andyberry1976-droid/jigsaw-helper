'use client';

import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import {
  assemble,
  evaluateAssembly,
  evaluateSuggestions,
  isTrueJoin,
  type Assembly,
  type AssemblyAccuracy,
  type SuggestionStats,
} from '@/lib/assemble';
import { cutIntoJigsawPieces } from '@/lib/jigsawShapes';
import { rankJoins } from '@/lib/pieceAnalysis';
import { scramblePuzzle, type ScrambledPuzzle } from '@/lib/puzzle';
import { seededRandom } from '@/lib/random';
import { drawAssembly, imageToDataUrl, typicalCellSize } from '@/lib/render';
import { computeGrid, loadImage } from '@/lib/splitImage';

const PRESETS = [12, 24, 48, 100, 150, 200, 300];
const MAX_PIECES = 300;
/** Longest side the picture is scaled to before cutting; keeps the in-browser analysis quick. */
const MAX_IMAGE_SIDE = 1000;
const EDGE_NAMES = ['top', 'right', 'bottom', 'left'];
const SUGGESTIONS_PER_EDGE = 3;

interface Outcome {
  puzzle: ScrambledPuzzle;
  assembly: Assembly;
  accuracy: AssemblyAccuracy;
  stats: SuggestionStats;
  cellSize: number;
  thumbs: Map<string, string>;
  rotated: boolean;
  timings: { cutMs: number; analyseMs: number; matchMs: number };
}

const tick = () => new Promise<void>((resolve) => setTimeout(resolve, 0));
const pct = (x: number) => (x * 100).toFixed(1) + '%';

export default function SolvePage() {
  const [file, setFile] = useState<File | null>(null);
  const [imageUrl, setImageUrl] = useState<string | null>(null);
  const [pieceCount, setPieceCount] = useState(48);
  const [rotate, setRotate] = useState(false);
  const [seed, setSeed] = useState(1);
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const [showCorrectness, setShowCorrectness] = useState(true);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const runId = useRef(0);

  useEffect(() => {
    if (!file) {
      setImageUrl(null);
      return;
    }
    const url = URL.createObjectURL(file);
    setImageUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  // Draw the assembled result whenever it (or the correctness overlay) changes.
  useEffect(() => {
    if (!outcome || !canvasRef.current) return;
    drawAssembly(canvasRef.current, {
      assembly: outcome.assembly,
      pieces: outcome.puzzle.pieces,
      cellSize: outcome.cellSize,
      correctness: showCorrectness ? outcome.accuracy : null,
    });
  }, [outcome, showCorrectness]);

  const run = async () => {
    if (!imageUrl) return;
    const id = ++runId.current;
    const stale = () => id !== runId.current;
    setError(null);
    setOutcome(null);
    setSelectedId(null);
    try {
      setStatus('Loading the image...');
      await tick();
      const img = await loadImage(imageUrl);
      if (stale()) return;
      const naturalW = img.naturalWidth || img.width;
      const naturalH = img.naturalHeight || img.height;
      const scale = Math.min(1, MAX_IMAGE_SIDE / Math.max(naturalW, naturalH));
      const w = Math.max(1, Math.round(naturalW * scale));
      const h = Math.max(1, Math.round(naturalH * scale));
      const source = document.createElement('canvas');
      source.width = w;
      source.height = h;
      source.getContext('2d')?.drawImage(img, 0, 0, w, h);

      setStatus('Cutting the picture into pieces...');
      await tick();
      const grid = computeGrid(pieceCount, w, h);
      const random = seededRandom(seed);
      const t0 = performance.now();
      const cut = cutIntoJigsawPieces(source, w, h, grid.rows, grid.cols, {
        outline: false, // a drawn outline would be part of the picture the matcher sees
        random,
        captureImageData: true,
        dataUrls: false,
      });
      const t1 = performance.now();

      setStatus('Shuffling and reading the edges of ' + grid.count + ' pieces...');
      await tick();
      const puzzle = scramblePuzzle(cut.pieces, grid.rows, grid.cols, random, rotate);
      const t2 = performance.now();
      if (stale()) return;

      setStatus('Matching edges and assembling...');
      await tick();
      const pieces = puzzle.pieces.map((p) => p.piece);
      const assembly = assemble(pieces, grid.rows, grid.cols, { allowRotation: rotate });
      const t3 = performance.now();
      const accuracy = evaluateAssembly(assembly, puzzle.truth, grid, rotate);
      const stats = evaluateSuggestions(pieces, puzzle.truth, rotate, 5);
      const thumbs = new Map(puzzle.pieces.map((p) => [p.piece.id, imageToDataUrl(p.image)]));
      if (stale()) return;

      setOutcome({
        puzzle,
        assembly,
        accuracy,
        stats,
        cellSize: typicalCellSize(pieces),
        thumbs,
        rotated: rotate,
        timings: { cutMs: t1 - t0, analyseMs: t2 - t1, matchMs: t3 - t2 },
      });
      setStatus(null);
    } catch (err) {
      if (stale()) return;
      setStatus(null);
      setError(err instanceof Error ? err.message : 'Something went wrong while solving the puzzle.');
    }
  };

  const selected = outcome && selectedId ? outcome.puzzle.pieces.find((p) => p.piece.id === selectedId) : null;
  const allPieces = outcome ? outcome.puzzle.pieces.map((p) => p.piece) : [];

  return (
    <main style={{ padding: '2rem', maxWidth: 1100, margin: '0 auto' }}>
      <p style={{ marginTop: 0 }}>
        <Link href="/" style={{ color: '#0366d6' }}>
          &larr; Back to Jigsaw Helper
        </Link>
      </p>
      <h1>Puzzle solver demo</h1>
      <p>
        Upload a picture. It is cut into interlocking pieces, the pieces are shuffled, and the matcher then works
        from nothing but the piece images: it reads each outline, classifies every side as flat, tab or blank,
        scores how well sides fit by shape and colour, and assembles the puzzle. Because the true layout is known,
        the result is scored. Everything runs in your browser; the picture is not uploaded anywhere.
      </p>

      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '1.5rem', alignItems: 'flex-end' }}>
        <div>
          <label htmlFor="solve-file" style={{ display: 'block', fontWeight: 600, marginBottom: '0.4rem' }}>
            Picture
          </label>
          <input
            id="solve-file"
            type="file"
            accept="image/*"
            onChange={(e) => {
              const picked = e.target.files?.[0];
              if (picked) setFile(picked);
            }}
          />
        </div>
        <div>
          <label htmlFor="solve-count" style={{ display: 'block', fontWeight: 600, marginBottom: '0.4rem' }}>
            Pieces (about)
          </label>
          <select
            id="solve-count"
            value={pieceCount}
            onChange={(e) => setPieceCount(Number(e.target.value))}
            style={{ padding: '0.25rem' }}
          >
            {PRESETS.map((p) => (
              <option key={p} value={p}>
                {p} (max {MAX_PIECES})
              </option>
            ))}
          </select>
        </div>
        <label style={{ display: 'flex', alignItems: 'center', gap: '0.3rem' }}>
          <input type="checkbox" checked={rotate} onChange={(e) => setRotate(e.target.checked)} />
          Also turn pieces by random quarter turns
        </label>
        <div>
          <label htmlFor="solve-seed" style={{ display: 'block', fontWeight: 600, marginBottom: '0.4rem' }}>
            Shape and shuffle seed
          </label>
          <input
            id="solve-seed"
            type="number"
            min={1}
            value={seed}
            onChange={(e) => setSeed(Math.max(1, Math.round(Number(e.target.value) || 1)))}
            style={{ width: 80, padding: '0.25rem' }}
          />
        </div>
        <button type="button" onClick={run} disabled={!imageUrl || status !== null} style={{ padding: '0.4rem 1rem' }}>
          Cut, shuffle and solve
        </button>
      </div>

      {status && <p style={{ color: '#666' }}>{status}</p>}
      {error && <p style={{ color: '#b00020' }}>{error}</p>}

      {outcome && (
        <section style={{ marginTop: '1.5rem' }}>
          <h2 style={{ marginBottom: '0.3rem' }}>Result</h2>
          <p style={{ fontSize: '1.1rem', margin: '0.3rem 0' }}>
            <strong>{pct(outcome.accuracy.accuracy)}</strong> of the pieces ended up in the right place (
            {outcome.accuracy.correct} of {outcome.accuracy.total}
            {outcome.rotated && ', and turned the right way'}) in a {outcome.assembly.rows} &times;{' '}
            {outcome.assembly.cols} grid.
          </p>
          <p style={{ color: '#444', margin: '0.3rem 0' }}>
            For the sides of pieces that truly touch ({outcome.stats.pairs} pairs): the right partner was the
            top suggestion {pct(outcome.stats.top1Rate)} of the time and within the top 5{' '}
            {pct(outcome.stats.topNRate)}.
          </p>
          <p style={{ color: '#666', fontSize: '0.85rem', margin: '0.3rem 0' }}>
            Cutting {outcome.timings.cutMs.toFixed(0)} ms &middot; shuffling and reading edges{' '}
            {outcome.timings.analyseMs.toFixed(0)} ms &middot; matching and assembling{' '}
            {outcome.timings.matchMs.toFixed(0)} ms.
            {outcome.rotated && outcome.accuracy.pictureTurns !== 0 && (
              <> The finished picture came out turned {outcome.accuracy.pictureTurns * 90} degrees; that is accepted, as the matcher cannot know which way up it should be.</>
            )}
          </p>

          <h3>Assembled by the matcher</h3>
          <label style={{ display: 'flex', alignItems: 'center', gap: '0.3rem', marginBottom: '0.5rem' }}>
            <input
              type="checkbox"
              checked={showCorrectness}
              onChange={(e) => setShowCorrectness(e.target.checked)}
            />
            Mark wrong cells in red
          </label>
          <canvas ref={canvasRef} style={{ maxWidth: '100%', border: '1px solid #ccc', background: '#f4f4f4' }} />

          <h3>Shuffled pieces (click one for its suggested neighbours)</h3>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.4rem' }}>
            {outcome.puzzle.pieces.map(({ piece }) => (
              <button
                key={piece.id}
                type="button"
                onClick={() => setSelectedId(piece.id)}
                title={piece.id + ' - ' + piece.edges.map((e, i) => EDGE_NAMES[i] + ': ' + e.type).join(', ')}
                style={{
                  padding: 2,
                  border: piece.id === selectedId ? '2px solid #0366d6' : '1px solid #ddd',
                  background: 'repeating-conic-gradient(#f3f3f3 0% 25%, #ffffff 0% 50%) 50% / 12px 12px',
                  cursor: 'pointer',
                }}
              >
                {/* eslint-disable-next-line @next/next/no-img-element -- canvas data URL */}
                <img
                  src={outcome.thumbs.get(piece.id)}
                  alt={'Piece ' + piece.id}
                  style={{ display: 'block', width: Math.max(36, Math.min(80, outcome.cellSize * 1.4)) }}
                />
              </button>
            ))}
          </div>

          {selected && (
            <div style={{ marginTop: '1rem', padding: '1rem', border: '1px solid #ddd' }}>
              <h3 style={{ marginTop: 0 }}>Suggested neighbours for {selected.piece.id}</h3>
              <p style={{ color: '#666', marginTop: 0, fontSize: '0.9rem' }}>
                Scores run from 0 to 1 (shape and colour combined). A tick means that suggestion really is the
                neighbour in the original picture.
              </p>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: '1rem' }}>
                {selected.piece.edges.map((edge, i) => {
                  const ranked = rankJoins(selected.piece, i, allPieces, outcome.rotated).slice(0, SUGGESTIONS_PER_EDGE);
                  return (
                    <div key={i}>
                      <strong>
                        {EDGE_NAMES[i]} side: {edge.type}
                      </strong>
                      {edge.type === 'flat' && <p style={{ margin: '0.3rem 0', color: '#666' }}>Straight edge, nothing joins here.</p>}
                      {ranked.map((s) => {
                        const ok = isTrueJoin(outcome.puzzle.truth, selected.piece.id, i, s.otherId, s.otherEdgeIndex);
                        return (
                          <div key={s.otherId + s.otherEdgeIndex} style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginTop: '0.3rem' }}>
                            {/* eslint-disable-next-line @next/next/no-img-element -- canvas data URL */}
                            <img src={outcome.thumbs.get(s.otherId)} alt={'Piece ' + s.otherId} style={{ width: 48 }} />
                            <span>
                              {s.otherId} ({EDGE_NAMES[s.otherEdgeIndex]} side) &middot; {s.score.toFixed(3)}{' '}
                              <span style={{ color: ok ? '#0a7a33' : '#b00020' }}>{ok ? '\u2713' : '\u2717'}</span>
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </section>
      )}
    </main>
  );
}
