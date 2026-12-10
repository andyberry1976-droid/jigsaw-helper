# Jigsaw Helper

A tool to help solve jigsaw puzzles by analyzing piece shapes and colors from uploaded images.

## Approach
- Upload a photo of your pieces
- Detect individual pieces
- Analyze edge shapes (flat / tab / blank) and color continuity
- Suggest promising matches without brute-force search

## Tools
- **Image splitter** ([/split](http://localhost:3000/split)): upload an image and break it into a chosen number of interlocking jigsaw pieces with smooth tab/blank edges (classic knob shapes drawn with cubic Bezier curves; the grid is sized to the image's aspect ratio). Download each piece as a transparent PNG, or view an assembled preview with the piece outlines drawn over the full image.

## Getting started
```bash
npm install
npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

## Stack
- Next.js + React
- Canvas-based piece analysis (shape + colour scoring)
