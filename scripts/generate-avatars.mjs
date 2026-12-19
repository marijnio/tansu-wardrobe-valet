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
        backHair: '',
        hair: `<path d="M56 64 C56 34, 104 32, 108 64 L104 52 L92 50 L80 54 L66 48 Z" fill="${ink}"/>`,
        headwear: `<path d="M55 54 C55 32, 105 32, 105 54 Z" fill="${accent}" stroke="${ink}" stroke-width="1.8"/><rect x="53" y="50" width="54" height="7" rx="3" fill="${surface}" stroke="${ink}" stroke-width="1.8"/>`,
        outfit: `<path d="M36 168 L44 114 L64 106 L80 120 L96 106 L116 114 L124 168 Z" fill="${surface}" stroke="${ink}" stroke-width="1.8"/><path d="M64 106 L74 128 L80 120 L86 128 L96 106" fill="${bg}" stroke="${ink}" stroke-width="1.6"/><line x1="80" y1="120" x2="80" y2="168" stroke="${ink}" stroke-width="1.4"/><rect x="92" y="132" width="16" height="18" rx="2" fill="none" stroke="${ink}" stroke-width="1.4"/>`,
        lashes: '',
      };
    case 'poplin':
      return {
        // Sleek chin-length bob behind face
        backHair: `<path d="M51 64 C49 84, 50 100, 56 108 L62 104 L62 82 Z" fill="${ink}"/><path d="M109 64 C111 84, 110 100, 104 108 L98 104 L98 82 Z" fill="${ink}"/><path d="M52 66 C52 38, 108 38, 108 66 Z" fill="${ink}"/>`,
        // Crisp side-parted bob bangs
        hair: `<path d="M54 68 C54 38, 106 38, 106 68 C98 52, 86 48, 72 52 C62 55, 58 60, 54 68 Z" fill="${ink}"/>`,
        headwear: '',
        // Structured tailored blazer over crisp collared poplin shirt
        outfit: `<path d="M36 168 L42 114 L64 106 L80 128 L96 106 L118 114 L124 168 Z" fill="${accent}" stroke="${ink}" stroke-width="1.8"/><path d="M64 106 L74 134 L80 128 L86 134 L96 106 Z" fill="#FFFFFF" stroke="${ink}" stroke-width="1.5"/><path d="M64 106 L58 130 L72 138 L80 128 M96 106 L102 130 L88 138 L80 128" fill="none" stroke="${ink}" stroke-width="1.6" stroke-linejoin="round"/>`,
        lashes: `<path d="M64 72 L61 70 M96 72 L99 70" stroke="${ink}" stroke-width="1.5" stroke-linecap="round"/>`,
      };
    case 'mohair':
      return {
        // Tousled wavy hair volume
        backHair: `<path d="M50 66 C48 40, 112 40, 110 66 C112 76, 108 84, 104 86 L56 86 C52 84, 48 76, 50 66 Z" fill="${ink}"/>`,
        // Wavy textured bangs
        hair: `<path d="M54 66 C54 36, 106 36, 106 66 L100 54 Q90 60 82 52 Q72 60 62 52 Z" fill="${ink}"/><path d="M64 46 Q80 42 96 48" fill="none" stroke="${surface}" stroke-width="1.3" stroke-linecap="round" opacity="0.55"/>`,
        headwear: '',
        // Textured open mohair cardigan over collared shirt
        outfit: `<path d="M34 168 L40 116 L64 106 L80 124 L96 106 L120 116 L126 168 Z" fill="${accent}" stroke="${ink}" stroke-width="1.8"/><path d="M64 106 L72 168 L88 168 L96 106 L80 124 Z" fill="${bg}" stroke="${ink}" stroke-width="1.5"/><circle cx="70" cy="138" r="2.2" fill="${surface}" stroke="${ink}" stroke-width="1.2"/><circle cx="70" cy="154" r="2.2" fill="${surface}" stroke="${ink}" stroke-width="1.2"/>`,
        lashes: '',
      };
    case 'linen':
    default:
      return {
        // Soft shoulder-length hair behind head and shoulders
        backHair: `<path d="M51 64 C46 92, 44 120, 48 134 C54 138, 60 132, 62 122 L62 84 Z" fill="${ink}"/><path d="M109 64 C114 92, 116 120, 112 134 C106 138, 100 132, 98 122 L98 84 Z" fill="${ink}"/><path d="M52 68 C50 40, 110 40, 108 68 Z" fill="${ink}"/>`,
        // Soft side-swept bangs & crown volume
        hair: `<path d="M54 70 C52 38, 108 38, 106 70 C98 54, 86 49, 76 54 C66 58, 59 62, 54 70 Z" fill="${ink}"/><path d="M66 48 Q84 44 98 56" fill="none" stroke="${surface}" stroke-width="1.3" stroke-linecap="round" opacity="0.6"/>`,
        headwear: '',
        // Cozy draped knitwear / cardigan collar
        outfit: `<path d="M34 168 L40 116 C48 104, 62 102, 80 106 C98 102, 112 104, 120 116 L126 168 Z" fill="${surface}" stroke="${ink}" stroke-width="1.8"/><path d="M56 106 C62 124, 98 124, 104 106" fill="${bg}" stroke="${ink}" stroke-width="1.6"/><line x1="72" y1="120" x2="72" y2="144" stroke="${accent}" stroke-width="1.8" stroke-linecap="round"/><line x1="88" y1="120" x2="88" y2="144" stroke="${accent}" stroke-width="1.8" stroke-linecap="round"/>`,
        // Delicate outer lash accents
        lashes: `<path d="M64 72 L61 70 M96 72 L99 70" stroke="${ink}" stroke-width="1.5" stroke-linecap="round"/>`,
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
  <!-- Back Hair -->
  ${feat.backHair}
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
  ${feat.lashes}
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
