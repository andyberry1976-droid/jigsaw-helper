'use client';

import Link from 'next/link';
import { useState } from 'react';

export default function Home() {
  const [imageUrl, setImageUrl] = useState<string | null>(null);

  const handleUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      setImageUrl(URL.createObjectURL(file));
    }
  };

  return (
    <main style={{ padding: '2rem', maxWidth: 800, margin: '0 auto' }}>
      <h1>Jigsaw Helper</h1>
      <p>Upload a photo of your puzzle pieces. Analysis of shapes and colours coming next.</p>

      <input type="file" accept="image/*" onChange={handleUpload} />

      <p>
        <Link href="/split" style={{ color: '#0366d6' }}>
          Try the image splitter: break a picture into a set number of pieces &rarr;
        </Link>
      </p>

      {imageUrl && (
        <div style={{ marginTop: '1.5rem' }}>
          <img src={imageUrl} alt="Uploaded pieces" style={{ maxWidth: '100%', border: '1px solid #ccc' }} />
          <p style={{ color: '#666' }}>Piece detection and suggestion engine will appear here.</p>
        </div>
      )}
    </main>
  );
}
