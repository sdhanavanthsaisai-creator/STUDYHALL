// Rasterises the dark abstract texture the download page's ripple tile distorts.
// Composed centre-weighted at roughly 2:1, because the tile crops to 3:1 on desktop and 1.5:1
// on phones with `cover` — a wide, off-centre composition loses its light source in both.
import sharp from 'sharp';
import { mkdirSync } from 'node:fs';

const W = 1600;
const H = 800;

const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
  <defs>
    <radialGradient id="core" cx="0.5" cy="0.52" r="0.46">
      <stop offset="0" stop-color="#ffffff" stop-opacity="0.18"/>
      <stop offset="0.42" stop-color="#c8ccd4" stop-opacity="0.06"/>
      <stop offset="1" stop-color="#000000" stop-opacity="0"/>
    </radialGradient>
    <radialGradient id="rim" cx="0.82" cy="0.24" r="0.42">
      <stop offset="0" stop-color="#ffffff" stop-opacity="0.09"/>
      <stop offset="1" stop-color="#000000" stop-opacity="0"/>
    </radialGradient>
    <radialGradient id="vignette" cx="0.5" cy="0.5" r="0.72">
      <stop offset="0.45" stop-color="#000000" stop-opacity="0"/>
      <stop offset="1" stop-color="#000000" stop-opacity="0.72"/>
    </radialGradient>
    <filter id="grain" x="0" y="0" width="100%" height="100%">
      <feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves="3" seed="7" result="noise"/>
      <feColorMatrix in="noise" type="saturate" values="0"/>
      <feComponentTransfer>
        <feFuncA type="linear" slope="0.2" intercept="0"/>
      </feComponentTransfer>
    </filter>
    <filter id="soften" x="-30%" y="-30%" width="160%" height="160%">
      <feGaussianBlur stdDeviation="30"/>
    </filter>
  </defs>
  <rect width="${W}" height="${H}" fill="#07070a"/>
  <g filter="url(#soften)">
    <rect width="${W}" height="${H}" fill="url(#core)"/>
    <rect width="${W}" height="${H}" fill="url(#rim)"/>
  </g>
  <!-- Closely spaced contours: the ripple displaces the surface, so the pattern needs
       mid-frequency detail with real contrast or the distortion has nothing to reveal. -->
  <g fill="none" stroke="#ffffff" stroke-opacity="0.13" stroke-width="1.1">
    ${Array.from({ length: 13 }, (_, i) => `<circle cx="800" cy="416" r="${54 + i * 58}"/>`).join('\n    ')}
  </g>
  <g fill="none" stroke="#ffffff" stroke-opacity="0.05" stroke-width="1">
    ${Array.from({ length: 22 }, (_, i) => `<circle cx="800" cy="416" r="${83 + i * 30}"/>`).join('\n    ')}
  </g>
  <rect width="${W}" height="${H}" fill="url(#vignette)"/>
  <rect width="${W}" height="${H}" filter="url(#grain)"/>
</svg>`;

mkdirSync('apk-site/public/art', { recursive: true });
await sharp(Buffer.from(svg)).png({ compressionLevel: 9, quality: 82 }).toFile('apk-site/public/art/spotlight.png');
const meta = await sharp('apk-site/public/art/spotlight.png').metadata();
console.log('apk-site/public/art/spotlight.png', meta.width + 'x' + meta.height, meta.size ?? '');
