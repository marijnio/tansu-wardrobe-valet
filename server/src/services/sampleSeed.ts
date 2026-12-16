import crypto from 'node:crypto';
import type { CreateGarmentInput, Garment } from '@tansu/shared';
import { createGarment, listGarments } from '../db/repositories.js';

interface SamplePiece extends CreateGarmentInput {
  days_ago_purchased?: number | null;
}

const SAMPLE_PIECES: SamplePiece[] = [
  {
    name: 'Heavyweight Boxy Pocket Tee',
    brand: 'Camber',
    category: 't-shirts',
    silhouette: 'boxy',
    fabric: '10oz combed cotton jersey',
    warmth: 'light',
    weather_sensitive: false,
    colors: ['off-white', 'ecru'],
    size: 'L',
    purchase_price: 55,
    condition: 'very_good',
    care_status: 'ready',
    notes: 'High-neck rib collar, sits cleanly above wide trousers.',
    days_ago_purchased: 140,
  },
  {
    name: 'Washed Charcoal Graphic Tee',
    brand: 'Uniqlo U',
    category: 't-shirts',
    silhouette: 'boxy',
    fabric: '7oz vintage cotton',
    warmth: 'light',
    weather_sensitive: false,
    colors: ['charcoal', 'faded black'],
    size: 'L',
    purchase_price: 29,
    condition: 'good',
    care_status: 'in_laundry',
    notes: 'In the wash after yesterday’s errands.',
    days_ago_purchased: 240,
  },
  {
    name: 'Relaxed Ecru Oxford Shirt',
    brand: 'Portuguese Flannel',
    category: 'casual-shirts',
    silhouette: 'relaxed',
    fabric: 'brushed cotton oxford',
    warmth: 'mid',
    weather_sensitive: false,
    colors: ['ecru', 'bone'],
    size: 'M',
    purchase_price: 115,
    condition: 'very_good',
    care_status: 'ready',
    notes: 'Works buttoned under tailoring or open over a tee.',
    days_ago_purchased: 95,
  },
  {
    name: 'Open-Collar Rayon Camp Shirt',
    brand: 'Universal Works',
    category: 'casual-shirts',
    silhouette: 'relaxed',
    fabric: 'drapey rayon twill',
    warmth: 'light',
    weather_sensitive: true,
    colors: ['terracotta', 'sand'],
    size: 'M',
    purchase_price: 130,
    condition: 'new_without_tags',
    care_status: 'needs_refresh',
    notes: 'Could use a quick steam, still ready to throw on.',
    days_ago_purchased: 120,
  },
  {
    name: 'Cropped Duck Canvas Chore Coat',
    brand: 'Carhartt WIP',
    category: 'jackets',
    silhouette: 'cropped',
    fabric: '12oz organic duck canvas',
    warmth: 'mid',
    weather_sensitive: false,
    colors: ['olive', 'moss'],
    size: 'L',
    purchase_price: 185,
    condition: 'very_good',
    care_status: 'ready',
    notes: 'Patch pockets, boxy cut that clears trouser waistbands.',
    days_ago_purchased: 210,
  },
  {
    name: 'Packable Ripstop Shell Parka',
    brand: 'Nanamica',
    category: 'coats',
    silhouette: 'relaxed',
    fabric: '3-layer waterproof nylon ripstop',
    warmth: 'mid',
    weather_sensitive: false,
    colors: ['cobalt', 'slate'],
    size: 'L',
    purchase_price: 340,
    condition: 'very_good',
    care_status: 'ready',
    notes: 'Sealed seams and storm hood for wet commutes.',
    days_ago_purchased: 320,
  },
  {
    name: 'Unstructured Wool Blend Blazer',
    brand: 'COS',
    category: 'suits',
    silhouette: 'tailored',
    fabric: 'lightweight tropical wool',
    warmth: 'mid',
    weather_sensitive: true,
    colors: ['charcoal'],
    size: '48',
    purchase_price: 225,
    condition: 'new_without_tags',
    care_status: 'needs_refresh',
    notes: 'Hang outside to air out after dinner, wearable anytime.',
    days_ago_purchased: 60,
  },
  {
    name: '14oz Selvedge Raw Denim Jeans',
    brand: 'Nudie Jeans',
    category: 'pants-shorts',
    silhouette: 'wide',
    fabric: '14oz Japanese raw selvedge denim',
    warmth: 'mid',
    weather_sensitive: true,
    colors: ['indigo'],
    size: '32x30',
    purchase_price: 175,
    condition: 'good',
    care_status: 'ready',
    notes: 'Keep dry in heavy rain to avoid dye transfer.',
    days_ago_purchased: 380,
  },
  {
    name: 'Wide Pleated Chino Trousers',
    brand: 'Beams Plus',
    category: 'pants-shorts',
    silhouette: 'wide',
    fabric: 'heavyweight cotton twill',
    warmth: 'mid',
    weather_sensitive: false,
    colors: ['stone', 'khaki'],
    size: '32x30',
    purchase_price: 145,
    condition: 'very_good',
    care_status: 'ready',
    notes: 'Double pleats, clean drape over loafers or runners.',
    days_ago_purchased: 180,
  },
  {
    name: 'Parachute Nylon Track Pants',
    brand: 'Nike ACG',
    category: 'activewear',
    silhouette: 'wide',
    fabric: 'crinkle nylon',
    warmth: 'light',
    weather_sensitive: false,
    colors: ['black'],
    size: 'M',
    purchase_price: 110,
    condition: 'very_good',
    care_status: 'ready',
    notes: 'Quick-dry utility bottoms with hem drawcords.',
    days_ago_purchased: 75,
  },
  {
    name: 'Suede Wallabee Moccasins',
    brand: 'Clarks Originals',
    category: 'footwear',
    silhouette: 'relaxed',
    fabric: 'oiled suede & crepe sole',
    warmth: 'mid',
    weather_sensitive: true,
    colors: ['tobacco', 'brown'],
    size: 'EU 43',
    purchase_price: 165,
    condition: 'good',
    care_status: 'ready',
    notes: 'Never wear in rain; crepe sole gets slick.',
    days_ago_purchased: 290,
  },
  {
    name: 'Weatherproof Trail Runners',
    brand: 'Salomon',
    category: 'footwear',
    silhouette: 'relaxed',
    fabric: 'Gore-Tex mesh & lugged rubber',
    warmth: 'mid',
    weather_sensitive: false,
    colors: ['slate', 'silver', 'black'],
    size: 'EU 43',
    purchase_price: 190,
    condition: 'very_good',
    care_status: 'ready',
    notes: 'All-weather daily beater sneakers.',
    days_ago_purchased: 160,
  },
  {
    name: 'Waxed Canvas Messenger Sling',
    brand: 'Filson',
    category: 'accessories',
    silhouette: 'relaxed',
    fabric: 'waxed cotton canvas',
    warmth: 'light',
    weather_sensitive: false,
    colors: ['mustard', 'ochre'],
    size: 'One size',
    care_status: 'ready',
    notes: 'Weather-resistant crossbody for daily carry.',
    days_ago_purchased: null,
  },
];

export function seedSampleWardrobe(): {
  created: Garment[];
  skipped: boolean;
} {
  const existing = listGarments();
  if (existing.length > 0) {
    return { created: [], skipped: true };
  }

  const now = Date.now();
  const created: Garment[] = [];

  for (const piece of SAMPLE_PIECES) {
    const purchaseDate =
      piece.days_ago_purchased !== null &&
      piece.days_ago_purchased !== undefined
        ? new Date(
            now - piece.days_ago_purchased * 24 * 60 * 60 * 1000
          )
            .toISOString()
            .slice(0, 10)
        : null;
    const createdAt = new Date(
      now - 60 * 24 * 60 * 60 * 1000
    ).toISOString();

    const g = createGarment(
      {
        name: piece.name,
        brand: piece.brand ?? null,
        category: piece.category,
        silhouette: piece.silhouette,
        fabric: piece.fabric,
        warmth: piece.warmth,
        weather_sensitive: piece.weather_sensitive,
        colors: piece.colors,
        size: piece.size ?? null,
        store_url: piece.store_url ?? null,
        purchase_date: purchaseDate,
        purchase_price: piece.purchase_price ?? null,
        condition: piece.condition ?? null,
        care_status: piece.care_status,
        notes: piece.notes,
      },
      {
        id: crypto.randomUUID(),
        created_at: createdAt,
      }
    );
    created.push(g);
  }

  return { created, skipped: false };
}
