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
        headwear: `<path d="M55 54 C55 32, 105 32, 105 54 Z" fill="${accent}" stroke="${ink}" stroke-width="1.8"/><rect x="53" y="50" width="54" height="7" rx="3" fill="${surface}" stroke="${ink}" stroke-width="1.8"/>`,
        outfit: `<path d="M36 168 L44 114 L64 106 L80 120 L96 106 L116 114 L124 168 Z" fill="${surface}" stroke="${ink}" stroke-width="1.8"/><path d="M64 106 L74 128 L80 120 L86 128 L96 106" fill="${bg}" stroke="${ink}" stroke-width="1.6"/><line x1="80" y1="120" x2="80" y2="168" stroke="${ink}" stroke-width="1.4"/><rect x="92" y="132" width="16" height="18" rx="2" fill="none" stroke="${ink}" stroke-width="1.4"/>`,
        glasses: '',
      };
    case 'rayon':
      return {
        hair: `<path d="M50 76 C46 34, 114 32, 110 76 C106 58, 96 52, 82 56 C68 50, 56 58, 50 76 Z" fill="${ink}"/><path d="M58 46 Q74 34 94 42" fill="none" stroke="${accent}" stroke-width="2" stroke-linecap="round"/>`,
        headwear: '',
        outfit: `<path d="M34 168 L42 114 L64 106 L80 128 L96 106 L118 114 L126 168 Z" fill="${surface}" stroke="${ink}" stroke-width="1.8"/><path d="M64 106 L54 128 L76 130 L80 128 L84 130 L106 128 L96 106" fill="${accent}" stroke="${ink}" stroke-width="1.6"/><circle cx="52" cy="144" r="3.5" fill="none" stroke="${ink}" stroke-width="1.4"/><circle cx="108" cy="138" r="3" fill="${accent}"/>`,
        glasses: `<rect x="61" y="70" width="16" height="10" rx="3" fill="${accent}" fill-opacity="0.22" stroke="${ink}" stroke-width="1.6"/><rect x="83" y="70" width="16" height="10" rx="3" fill="${accent}" fill-opacity="0.22" stroke="${ink}" stroke-width="1.6"/><line x1="77" y1="74" x2="83" y2="74" stroke="${ink}" stroke-width="1.6"/>`,
      };
    case 'nylon':
      return {
        hair: `<path d="M52 68 L48 44 L66 48 L76 30 L88 46 L108 36 L106 68 L96 52 L80 56 L62 50 Z" fill="${ink}"/>`,
        headwear: `<path d="M48 76 C48 34, 112 34, 112 76" fill="none" stroke="${accent}" stroke-width="3"/><rect x="44" y="68" width="8" height="19" rx="4" fill="${accent}" stroke="${ink}" stroke-width="1.6"/><rect x="108" y="68" width="8" height="19" rx="4" fill="${accent}" stroke="${ink}" stroke-width="1.6"/>`,
        outfit: `<path d="M34 168 L42 114 L60 100 L100 100 L118 114 L126 168 Z" fill="${surface}" stroke="${ink}" stroke-width="1.8"/><path d="M60 100 L64 116 L96 116 L100 100 Z" fill="${accent}" stroke="${ink}" stroke-width="1.5"/><line x1="80" y1="116" x2="80" y2="168" stroke="${ink}" stroke-width="1.6"/><path d="M44 138 L66 138 M94 138 L116 138" stroke="${accent}" stroke-width="2.5" stroke-linecap="round"/>`,
        glasses: '',
      };
    case 'linen':
      return {
        hair: `<path d="M53 74 C50 38, 110 38, 107 74 C98 54, 86 50, 80 54 C72 50, 62 54, 53 74 Z" fill="${ink}"/>`,
        headwear: '',
        outfit: `<path d="M34 168 L40 116 C48 104, 62 102, 80 106 C98 102, 112 104, 120 116 L126 168 Z" fill="${surface}" stroke="${ink}" stroke-width="1.8"/><path d="M56 106 C62 124, 98 124, 104 106" fill="${bg}" stroke="${ink}" stroke-width="1.6"/><line x1="72" y1="120" x2="72" y2="144" stroke="${accent}" stroke-width="1.8" stroke-linecap="round"/><line x1="88" y1="120" x2="88" y2="144" stroke="${accent}" stroke-width="1.8" stroke-linecap="round"/>`,
        glasses: '',
      };
    case 'serge':
      return {
        hair: `<path d="M54 70 C52 36, 108 32, 106 68 C100 48, 84 44, 66 52 L58 64 Z" fill="${ink}"/><path d="M62 44 L98 40" stroke="${surface}" stroke-width="1.4"/>`,
        headwear: '',
        outfit: `<path d="M34 168 L42 114 L66 106 L80 142 L94 106 L118 114 L126 168 Z" fill="${ink}" stroke="${ink}" stroke-width="1.6"/><polygon points="66,106 80,142 94,106" fill="${bg}" stroke="${ink}" stroke-width="1.5"/><polygon points="77,114 83,114 84,148 80,154 76,148" fill="${accent}"/><path d="M58 108 L68 134 L76 132 M102 108 L92 134 L84 132" fill="none" stroke="${surface}" stroke-width="1.6" stroke-linecap="round"/>`,
        glasses: '',
      };
    case 'poplin':
    default:
      return {
        hair: `<path d="M54 68 C54 34, 108 36, 106 70 L98 52 L84 56 L72 48 L58 56 Z" fill="${ink}"/>`,
        headwear: `<rect x="54" y="42" width="52" height="10" rx="4" fill="${surface}" stroke="${ink}" stroke-width="1.8"/><rect x="58" y="44" width="18" height="6" rx="2" fill="${accent}" stroke="${ink}" stroke-width="1.2"/><rect x="84" y="44" width="18" height="6" rx="2" fill="${accent}" stroke="${ink}" stroke-width="1.2"/>`,
        outfit: `<path d="M34 168 L42 112 L62 102 L98 102 L118 112 L126 168 Z" fill="${accent}" stroke="${ink}" stroke-width="1.8"/><path d="M60 102 L68 120 L92 120 L100 102 Z" fill="${surface}" stroke="${ink}" stroke-width="1.6"/><line x1="48" y1="112" x2="108" y2="168" stroke="${ink}" stroke-width="5" stroke-linecap="round"/><line x1="48" y1="112" x2="108" y2="168" stroke="${bg}" stroke-width="1.8" stroke-linecap="round"/>`,
        glasses: '',
      };
  }
}

function getExpression(state, ink, accent) {
  switch (state) {
    case 'weather_rain':
      return {
        eyes: `<line x1="65" y1="74" x2="73" y2="74" stroke="${ink}" stroke-width="2" stroke-linecap="round"/><line x1="87" y1="74" x2="95" y2="74" stroke="${ink}" stroke-width="2" stroke-linecap="round"/><circle cx="69" cy="76" r="1.8" fill="${ink}"/><circle cx="91" cy="76" r="1.8" fill="${ink}"/>`,
        brows: `<path d="M63 67 L74 69 M86 69 L97 67" stroke="${ink}" stroke-width="1.6" stroke-linecap="round"/>`,
        mouth: `<path d="M74 92 L86 92" stroke="${ink}" stroke-width="1.8" stroke-linecap="round"/>`,
        overlay: `<g stroke="${accent}" stroke-width="1.6" stroke-linecap="round" opacity="0.65">
          <line x1="22" y1="22" x2="18" y2="34"/><line x1="36" y1="30" x2="32" y2="42"/>
          <line x1="136" y1="24" x2="132" y2="36"/><line x1="142" y1="46" x2="138" y2="58"/>
        </g>`,
      };
    case 'laundry_alert':
      return {
        eyes: `<path d="M64 75 Q69 71 74 75" fill="none" stroke="${ink}" stroke-width="2" stroke-linecap="round"/><path d="M86 75 Q91 71 96 75" fill="none" stroke="${ink}" stroke-width="2" stroke-linecap="round"/>`,
        brows: `<path d="M63 66 Q69 63 74 67 M86 67 Q91 63 97 66" fill="none" stroke="${ink}" stroke-width="1.6" stroke-linecap="round"/>`,
        mouth: `<path d="M74 92 Q80 88 86 92" fill="none" stroke="${ink}" stroke-width="1.8" stroke-linecap="round"/>`,
        overlay: `<g fill="none" stroke="${accent}" stroke-width="1.6" opacity="0.7">
          <circle cx="26" cy="36" r="6"/><circle cx="37" cy="24" r="3.5"/><circle cx="134" cy="38" r="5"/>
        </g>`,
      };
    case 'approved':
      return {
        eyes: `<path d="M64 75 Q69 70 74 75" fill="none" stroke="${ink}" stroke-width="2" stroke-linecap="round"/><path d="M86 75 Q91 70 96 75" fill="none" stroke="${ink}" stroke-width="2" stroke-linecap="round"/>`,
        brows: `<path d="M63 66 L74 65 M86 65 L97 66" stroke="${ink}" stroke-width="1.6" stroke-linecap="round"/>`,
        mouth: `<path d="M72 90 Q80 96 88 90" fill="none" stroke="${ink}" stroke-width="2" stroke-linecap="round"/>`,
        overlay: `<circle cx="132" cy="26" r="10" fill="${accent}" fill-opacity="0.18" stroke="${accent}" stroke-width="1.6"/>
        <path d="M127 26 L130.5 29.5 L137 22.5" fill="none" stroke="${accent}" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>`,
      };
    case 'judging':
      return {
        eyes: `<rect x="64" y="72.5" width="10" height="3.2" rx="1.6" fill="${ink}"/><rect x="86" y="72.5" width="10" height="3.2" rx="1.6" fill="${ink}"/>`,
        brows: `<path d="M63 67 L75 69.5 M97 67 L85 69.5" stroke="${ink}" stroke-width="1.8" stroke-linecap="round"/>`,
        mouth: `<path d="M74 92 L86 90" stroke="${ink}" stroke-width="1.8" stroke-linecap="round"/>`,
        overlay: `<g fill="${ink}" opacity="0.35">
          <circle cx="128" cy="24" r="1.8"/><circle cx="134" cy="24" r="1.8"/><circle cx="140" cy="24" r="1.8"/>
        </g>`,
      };
    case 'default':
    default:
      return {
        eyes: `<circle cx="69" cy="74" r="2.6" fill="${ink}"/><circle cx="91" cy="74" r="2.6" fill="${ink}"/>`,
        brows: `<path d="M63 67 L74 67 M86 67 L97 67" stroke="${ink}" stroke-width="1.6" stroke-linecap="round"/>`,
        mouth: `<path d="M74 91 Q80 94 86 91" fill="none" stroke="${ink}" stroke-width="1.8" stroke-linecap="round"/>`,
        overlay: '',
      };
  }
}

function renderSvg(valet, state) {
  const { bg, ink, accent, surface } = valet.theme;
  const feat = getCharacterFeatures(valet.id, ink, accent, surface, bg);
  const expr = getExpression(state, ink, accent);

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 168" width="160" height="168" role="img" aria-label="${valet.name} (${state})">
  <circle cx="80" cy="84" r="64" fill="${accent}" fill-opacity="0.08"/>
  <!-- Neck & Outfit -->
  <rect x="70" y="96" width="20" height="20" fill="${bg}" stroke="${ink}" stroke-width="1.8"/>
  ${feat.outfit}
  <!-- Head -->
  <path d="M56 64 C56 44, 104 44, 104 64 L104 82 C104 97, 92 105, 80 105 C68 105, 56 97, 56 82 Z" fill="${bg}" stroke="${ink}" stroke-width="1.9"/>
  <!-- Ears -->
  <path d="M56 72 C51 72, 51 84, 56 84" fill="${bg}" stroke="${ink}" stroke-width="1.8"/>
  <path d="M104 72 C109 72, 109 84, 104 84" fill="${bg}" stroke="${ink}" stroke-width="1.8"/>
  <!-- Face -->
  ${expr.brows}
  ${expr.eyes}
  ${feat.glasses}
  <path d="M80 77 L78 85 L82 86" fill="none" stroke="${ink}" stroke-width="1.5" stroke-linecap="round"/>
  ${expr.mouth}
  <!-- Hair & Headwear -->
  ${feat.hair}
  ${feat.headwear}
  <!-- Subtle State Cue -->
  ${expr.overlay}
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

console.log(`Regenerated ${count} soft placeholder SVGs in ${outBase}`);
