import Link from 'next/link';

export default function Home() {
  return (
    <main style={{ padding: '2rem', maxWidth: 800, margin: '0 auto' }}>
      <h1>Jigsaw Helper</h1>
      <p>
        A jigsaw toolkit that runs in your browser: cut a picture into interlocking pieces, and let a matcher that
        reads piece outlines and colours suggest which pieces belong together and put the puzzle back together.
      </p>

      <ul style={{ lineHeight: 1.8 }}>
        <li>
          <Link href="/solve" style={{ color: '#0366d6' }}>
            Puzzle solver demo
          </Link>
          : cut a picture, shuffle the pieces, and watch the matcher suggest neighbours and assemble the result,
          with an accuracy score.
        </li>
        <li>
          <Link href="/split" style={{ color: '#0366d6' }}>
            Image splitter
          </Link>
          : break a picture into a chosen number of interlocking pieces and download them as transparent PNGs.
        </li>
      </ul>

      <p style={{ color: '#666' }}>
        The matcher works on piece images with a transparent background, such as the ones the splitter makes.
        Photos of real puzzle pieces are not supported yet.
      </p>
    </main>
  );
}
