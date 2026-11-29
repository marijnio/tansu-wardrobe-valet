import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const valetsPath = path.join(rootDir, 'config', 'valets.json');
const outBase = path.join(rootDir, 'client', 'public', 'assets', 'valets');

const { valets } = JSON.parse(fs.readFileSync(valetsPath, 'utf8'));

const STATES = ['default', 'weather_rain', 'laundry_alert', 'approved', 'judging'];

function getCharacterFeatures(id, ink, accent, surface, bg) {
  switch (id) {
    case 'chino':
      return {
        hair: `<path d="M56 64 C56 34, 104 32, 108 64 L104 52 L92 50 L80 54 L66 48 Z" fill="${ink}"/>`,
        headwear: `<path d="M54 54 C54 30, 106 30, 106 54 Z" fill="${accent}" stroke="${ink}" stroke-width="2.5"/><rect x="52" y="50" width="56" height="8" rx="2" fill="${surface}" stroke="${ink}" stroke-width="2.5"/>`,
        outfit: `<path d="M36 168 L44 114 L64 106 L80 120 L96 106 L116 114 L124 168 Z" fill="${surface}" stroke="${ink}" stroke-width="2.5"/><path d="M64 106 L74 128 L80 120 L86 128 L96 106" fill="${bg}" stroke="${ink}" stroke-width="2.5"/><line x1="80" y1="120" x2="80" y2="168" stroke="${ink}" stroke-width="2"/><rect x="92" y="132" width="16" height="18" fill="none" stroke="${ink}" stroke-width="2"/>`,
        glasses: '',
        code: 'CH-01',
      };
    case 'rayon':
      return {
        hair: `<path d="M50 76 C46 34, 114 32, 110 76 C106 58, 96 52, 82 56 C68 50, 56 58, 50 76 Z" fill="${ink}"/><path d="M58 46 Q74 34 94 42" fill="none" stroke="${accent}" stroke-width="2.5"/>`,
        headwear: '',
        outfit: `<path d="M34 168 L42 114 L64 106 L80 128 L96 106 L118 114 L126 168 Z" fill="${surface}" stroke="${ink}" stroke-width="2.5"/><path d="M64 106 L54 128 L76 130 L80 128 L84 130 L106 128 L96 106" fill="${accent}" stroke="${ink}" stroke-width="2.2"/><circle cx="52" cy="144" r="4" fill="none" stroke="${ink}" stroke-width="1.8"/><circle cx="108" cy="138" r="3.5" fill="${accent}"/>`,
        glasses: `<rect x="61" y="70" width="16" height="10" rx="2" fill="${accent}" fill-opacity="0.25" stroke="${ink}" stroke-width="2"/><rect x="83" y="70" width="16" height="10" rx="2" fill="${accent}" fill-opacity="0.25" stroke="${ink}" stroke-width="2"/><line x1="77" y1="74" x2="83" y2="74" stroke="${ink}" stroke-width="2"/>`,
        code: 'RY-02',
      };
    case 'nylon':
      return {
        hair: `<path d="M52 68 L48 44 L66 48 L76 30 L88 46 L108 36 L106 68 L96 52 L80 56 L62 50 Z" fill="${ink}"/>`,
        headwear: `<path d="M48 76 C48 34, 112 34, 112 76" fill="none" stroke="${accent}" stroke-width="3.5"/><rect x="44" y="68" width="8" height="20" rx="3" fill="${accent}" stroke="${ink}" stroke-width="2"/><rect x="108" y="68" width="8" height="20" rx="3" fill="${accent}" stroke="${ink}" stroke-width="2"/>`,
        outfit: `<path d="M34 168 L42 114 L60 100 L100 100 L118 114 L126 168 Z" fill="${surface}" stroke="${ink}" stroke-width="2.5"/><path d="M60 100 L64 116 L96 116 L100 100 Z" fill="${accent}" stroke="${ink}" stroke-width="2"/><line x1="80" y1="116" x2="80" y2="168" stroke="${ink}" stroke-width="2.2"/><path d="M42 138 L66 138 M94 138 L118 138" stroke="${accent}" stroke-width="3"/>`,
        glasses: '',
        code: 'NY-03',
      };
    case 'linen':
      return {
        hair: `<path d="M53 74 C50 38, 110 38, 107 74 C98 54, 86 50, 80 54 C72 50, 62 54, 53 74 Z" fill="${ink}"/>`,
        headwear: '',
        outfit: `<path d="M34 168 L40 116 C48 104, 62 102, 80 106 C98 102, 112 104, 120 116 L126 168 Z" fill="${surface}" stroke="${ink}" stroke-width="2.5"/><path d="M56 106 C62 124, 98 124, 104 106" fill="${bg}" stroke="${ink}" stroke-width="2.2"/><line x1="72" y1="120" x2="72" y2="144" stroke="${accent}" stroke-width="2.2"/><line x1="88" y1="120" x2="88" y2="144" stroke="${accent}" stroke-width="2.2"/>`,
        glasses: '',
        code: 'LN-04',
      };
    case 'serge':
      return {
        hair: `<path d="M54 70 C52 36, 108 32, 106 68 C100 48, 84 44, 66 52 L58 64 Z" fill="${ink}"/><path d="M62 44 L98 40" stroke="${surface}" stroke-width="1.5"/>`,
        headwear: '',
        outfit: `<path d="M34 168 L42 114 L66 106 L80 142 L94 106 L118 114 L126 168 Z" fill="${ink}" stroke="${ink}" stroke-width="2"/><polygon points="66,106 80,142 94,106" fill="${bg}" stroke="${ink}" stroke-width="2"/><polygon points="77,114 83,114 84,148 80,154 76,148" fill="${accent}"/><path d="M58 108 L68 134 L76 132 M102 108 L92 134 L84 132" fill="none" stroke="${surface}" stroke-width="2"/>`,
        glasses: '',
        code: 'SG-05',
      };
    case 'poplin':
    default:
      return {
        hair: `<path d="M54 68 C54 34, 108 36, 106 70 L98 52 L84 56 L72 48 L58 56 Z" fill="${ink}"/>`,
        headwear: `<rect x="54" y="42" width="52" height="10" rx="3" fill="${surface}" stroke="${ink}" stroke-width="2.2"/><rect x="58" y="44" width="18" height="6" rx="1" fill="${accent}" stroke="${ink}" stroke-width="1.5"/><rect x="84" y="44" width="18" height="6" rx="1" fill="${accent}" stroke="${ink}" stroke-width="1.5"/>`,
        outfit: `<path d="M34 168 L42 112 L62 102 L98 102 L118 112 L126 168 Z" fill="${accent}" stroke="${ink}" stroke-width="2.5"/><path d="M60 102 L68 120 L92 120 L100 102 Z" fill="${surface}" stroke="${ink}" stroke-width="2"/><line x1="48" y1="112" x2="108" y2="168" stroke="${ink}" stroke-width="6"/><line x1="48" y1="112" x2="108" y2="168" stroke="${bg}" stroke-width="2"/>`,
        glasses: '',
        code: 'PP-06',
      };
  }
}

function getExpression(state, ink, accent) {
  switch (state) {
    case 'weather_rain':
      return {
        eyes: `<line x1="65" y1="74" x2="73" y2="74" stroke="${ink}" stroke-width="2.4"/><line x1="87" y1="74" x2="95" y2="74" stroke="${ink}" stroke-width="2.4"/><circle cx="69" cy="76" r="2" fill="${ink}"/><circle cx="91" cy="76" r="2" fill="${ink}"/>`,
        brows: `<path d="M63 67 L74 69 M86 69 L97 67" stroke="${ink}" stroke-width="2"/>`,
        mouth: `<path d="M74 92 L86 92" stroke="${ink}" stroke-width="2.2"/>`,
        overlay: `<g stroke="${accent}" stroke-width="2" stroke-linecap="round" opacity="0.85">
          <line x1="20" y1="18" x2="14" y2="34"/><line x1="34" y1="26" x2="28" y2="42"/>
          <line x1="138" y1="20" x2="132" y2="36"/><line x1="146" y1="42" x2="140" y2="58"/>
          <line x1="24" y1="84" x2="18" y2="100"/>
        </g>
        <rect x="108" y="12" width="40" height="16" fill="${ink}"/><text x="128" y="23" font-family="monospace" font-size="9" font-weight="bold" fill="#FFFFFF" text-anchor="middle">RAIN</text>`,
      };
    case 'laundry_alert':
      return {
        eyes: `<path d="M64 75 Q69 71 74 75" fill="none" stroke="${ink}" stroke-width="2.4"/><path d="M86 75 Q91 71 96 75" fill="none" stroke="${ink}" stroke-width="2.4"/>`,
        brows: `<path d="M63 66 Q69 63 74 67 M86 67 Q91 63 97 66" fill="none" stroke="${ink}" stroke-width="2"/>`,
        mouth: `<path d="M74 92 Q80 88 86 92" fill="none" stroke="${ink}" stroke-width="2.2"/>`,
        overlay: `<g fill="none" stroke="${accent}" stroke-width="2">
          <circle cx="26" cy="36" r="7"/><circle cx="38" cy="24" r="4"/><circle cx="134" cy="40" r="6"/>
        </g>
        <rect x="104" y="12" width="44" height="16" fill="${accent}" stroke="${ink}" stroke-width="1.5"/><text x="126" y="23" font-family="monospace" font-size="9" font-weight="bold" fill="${ink}" text-anchor="middle">WASH</text>`,
      };
    case 'approved':
      return {
        eyes: `<path d="M64 75 Q69 69 74 75" fill="none" stroke="${ink}" stroke-width="2.5"/><path d="M86 75 Q91 69 96 75" fill="none" stroke="${ink}" stroke-width="2.5"/>`,
        brows: `<path d="M63 66 L74 65 M86 65 L97 66" stroke="${ink}" stroke-width="2"/>`,
        mouth: `<path d="M72 90 Q80 97 88 90" fill="none" stroke="${ink}" stroke-width="2.4"/>`,
        overlay: `<g transform="translate(114, 14) rotate(-6)">
          <rect x="0" y="0" width="34" height="20" fill="${accent}" stroke="${ink}" stroke-width="2"/>
          <text x="17" y="13" font-family="monospace" font-size="10" font-weight="bold" fill="#FFFFFF" text-anchor="middle">OK!</text>
        </g>`,
      };
    case 'judging':
      return {
        eyes: `<rect x="63" y="72" width="12" height="4" fill="${ink}"/><rect x="85" y="72" width="12" height="4" fill="${ink}"/>`,
        brows: `<path d="M62 67 L75 70 M98 67 L85 70" stroke="${ink}" stroke-width="2.4"/>`,
        mouth: `<path d="M74 93 L86 90" stroke="${ink}" stroke-width="2.2"/>`,
        overlay: `<g stroke="${ink}" stroke-width="1.5" opacity="0.45">
          <line x1="12" y1="20" x2="40" y2="42"/><line x1="12" y1="38" x2="36" y2="52"/>
          <line x1="148" y1="22" x2="120" y2="44"/><line x1="148" y1="40" x2="124" y2="54"/>
        </g>
        <rect x="114" y="12" width="34" height="16" fill="${ink}"/><text x="131" y="23" font-family="monospace" font-size="9" font-weight="bold" fill="#FFFFFF" text-anchor="middle">HMM</text>`,
      };
    case 'default':
    default:
      return {
        eyes: `<circle cx="69" cy="74" r="3" fill="${ink}"/><circle cx="91" cy="74" r="3" fill="${ink}"/>`,
        brows: `<path d="M63 67 L74 67 M86 67 L97 67" stroke="${ink}" stroke-width="2"/>`,
        mouth: `<path d="M74 91 Q80 94 86 91" fill="none" stroke="${ink}" stroke-width="2.2"/>`,
        overlay: '',
      };
  }
}

function renderSvg(valet, state) {
  const { bg, surface, ink, accent } = valet.theme;
  const feat = getCharacterFeatures(valet.id, ink, accent, surface, bg);
  const expr = getExpression(state, ink, accent);

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 168" width="160" height="168" role="img" aria-label="${valet.name} (${state})">
  <defs>
    <pattern id="dots-${valet.id}-${state}" width="8" height="8" patternUnits="userSpaceOnUse">
      <circle cx="2" cy="2" r="1" fill="${ink}" fill-opacity="0.14"/>
    </pattern>
  </defs>
  <rect x="0" y="0" width="160" height="168" fill="${bg}"/>
  <rect x="8" y="8" width="144" height="152" fill="url(#dots-${valet.id}-${state})" stroke="${ink}" stroke-width="2"/>
  <path d="M16 144 L144 144" stroke="${accent}" stroke-width="4" opacity="0.35"/>
  <!-- Neck & Outfit -->
  <rect x="70" y="96" width="20" height="20" fill="${bg}" stroke="${ink}" stroke-width="2.2"/>
  ${feat.outfit}
  <!-- Head -->
  <path d="M56 64 C56 44, 104 44, 104 64 L104 82 C104 97, 92 105, 80 105 C68 105, 56 97, 56 82 Z" fill="${bg}" stroke="${ink}" stroke-width="2.5"/>
  <!-- Ears -->
  <path d="M56 72 C51 72, 51 84, 56 84" fill="${bg}" stroke="${ink}" stroke-width="2.2"/>
  <path d="M104 72 C109 72, 109 84, 104 84" fill="${bg}" stroke="${ink}" stroke-width="2.2"/>
  <!-- Face -->
  ${expr.brows}
  ${expr.eyes}
  ${feat.glasses}
  <path d="M80 77 L78 85 L82 86" fill="none" stroke="${ink}" stroke-width="1.8" stroke-linecap="round"/>
  ${expr.mouth}
  <!-- Hair & Headwear -->
  ${feat.hair}
  ${feat.headwear}
  <!-- Manga State Overlay -->
  ${expr.overlay}
  <!-- Panel Tag -->
  <rect x="12" y="12" width="42" height="15" fill="${surface}" stroke="${ink}" stroke-width="1.5"/>
  <text x="33" y="22.5" font-family="monospace" font-size="8.5" font-weight="bold" fill="${ink}" text-anchor="middle">${feat.code}</text>
</svg>
`;
}

let count = 0;
for (const valet of valets) {
  const dir = path.join(outBase, valet.id);
  fs.mkdirSync(dir, { recursive: true });
  for (const state of STATES) {
    const svg = renderSvg(valet, state);
    fs.writeFileSync(path.join(dir, `${state}.svg`), svg, 'utf8');
    count += 1;
  }
}

console.log(`Generated ${count} manga-panel SVG avatars in ${outBase}`);
