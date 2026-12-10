# Jigsaw Helper

A browser-based jigsaw toolkit. It cuts a picture into interlocking pieces, and it contains a matcher that works out which pieces belong together from nothing but the piece images: it reads each outline, classifies every side as flat, tab or blank, scores how well two sides fit by shape and colour, and assembles a puzzle with a greedy search. Everything runs in the browser; no image is uploaded anywhere.

## What works

### Image splitter (`/split`)
Upload a picture, choose how many pieces (1 to 1000) and get interlocking pieces with classic knob shapes drawn from cubic Bezier curves, sized to the picture's aspect ratio. Download each piece as a transparent PNG, shuffle them, or view an assembled preview.

### Puzzle solver demo (`/solve`)
1. Upload a picture (it is scaled to at most 1000 px on its longest side).
2. It is cut with the splitter (without the drawn outline), the pieces are shuffled, and optionally each piece is turned by a random quarter turn.
3. The matcher sees only the piece images and does the following:
   - **Edge extraction** (`lib/edgeExtraction.ts`): alpha mask of the piece, outline tracing, four corners, four sides. Each side is classified flat, tab or blank, described by a normalised shape profile (48 points along the side, measured in side lengths) and by Lab colours sampled just inside the outline.
   - **Scoring** (`lib/pieceAnalysis.ts`): `scoreEdgeJoin` returns 0 for flat sides and for tab-tab or blank-blank pairs. Otherwise `score = 0.35 * shapeSimilarity + 0.65 * colourSimilarity`. Shape similarity compares one outline with the other laid onto it (a tab against a blank); colour similarity is the mean Lab distance between the colours facing each other across the join. Both are mapped to 0..1 with documented scale constants.
   - **Suggestions**: for each piece, the top candidate partners for every side, without trying every arrangement. Upright pieces are only compared with the opposite side of the other piece; with rotation on, any side can face any side.
   - **Greedy assembly** (`lib/assemble.ts`): starts from a corner piece and repeatedly places the most convincing piece in a free cell next to the placed ones, using flat sides to respect the border. When rotation is on, the best few corner seeds are tried and the arrangement with the best total score is kept.
4. The page shows the assembled picture, how many pieces are in the right place, how often the true partner was the top suggestion (and within the top 5) for sides that really touch, and per-piece suggestions with a tick where the suggestion is correct.

## Tests

```bash
npm install
npm test
```

The tests (vitest) run in Node. The analysis works on plain RGBA arrays, and the real splitter is run in Node using `@napi-rs/canvas` (a dev dependency), so the end-to-end tests cut a generated puzzle, shuffle it, read the edges back from the pixels and check the result against the known layout. They cover pixel helpers, edge classification (checked against the splitter's own labels for every side), scoring rules and ranking, the assembler and the accuracy measures. The test picture is generated in code (gradients, hills, stripes, blocks and noise).

## Run it

```bash
npm install
npm run dev     # http://localhost:3000
npm run build   # production build
```

## Layout
- `app/` - pages: home, `/split`, `/solve`
- `lib/jigsawShapes.ts` - interlocking shapes and cutting
- `lib/edgeExtraction.ts`, `lib/pieceAnalysis.ts`, `lib/assemble.ts`, `lib/puzzle.ts` - the matcher
- `lib/pixels.ts`, `lib/random.ts`, `lib/render.ts` - helpers
- `tests/` - unit and end-to-end tests

## Limitations
- The matcher is tested on pieces made by this app's splitter: clean images on a transparent background with right-angled corners. **Photos of real puzzle pieces are not supported yet** (no background removal, piece detection from a single photo, or perspective and lighting correction).
- Pieces may only be turned by multiples of 90 degrees. Free rotation is not handled.
- Corners are found as the outline points furthest in the diagonal directions, which assumes knobs stay clear of the corners, as they do on classic pieces.
- Accuracy depends on the picture and the piece size. On the generated test pictures it is typically full or close to it for up to a few hundred pieces of 40+ pixels, and it falls off with very small pieces, large piece counts and flat, repetitive pictures. The solver page is limited to 300 pieces.
- The assembler is greedy, so one early mistake can shift pieces. There is no backtracking.

## Licence
MIT, see `LICENSE`.
