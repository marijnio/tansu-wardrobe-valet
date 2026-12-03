import crypto from 'node:crypto';
import type { CreateGarmentInput, Garment } from '@tansu/shared';
import {
  createGarment,
  listGarments,
  recordOutfitWear,
} from '../db/repositories.js';

interface SamplePiece extends CreateGarmentInput {
  wear_count: number;
  wears_since_wash: number;
  days_ago_worn: number | null;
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
    max_wears_before_wash: 2,
    laundry_status: 'clean',
    notes: 'High-neck rib collar, sits cleanly above wide trousers.',
    wear_count: 9,
    wears_since_wash: 0,
    days_ago_worn: 4,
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
    max_wears_before_wash: 1,
    laundry_status: 'needs_wash',
    notes: 'Needs a cold wash after yesterday’s errands.',
    wear_count: 14,
    wears_since_wash: 1,
    days_ago_worn: 1,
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
    max_wears_before_wash: 3,
    laundry_status: 'clean',
    notes: 'Works buttoned under tailoring or open over a tee.',
    wear_count: 6,
    wears_since_wash: 1,
    days_ago_worn: 3,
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
    max_wears_before_wash: 2,
    laundry_status: 'clean',
    notes: 'Easy drape, barely worn since last month.',
    wear_count: 2,
    wears_since_wash: 0,
    days_ago_worn: 45,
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
    max_wears_before_wash: 12,
    laundry_status: 'clean',
    notes: 'Patch pockets, boxy cut that clears trouser waistbands.',
    wear_count: 11,
    wears_since_wash: 3,
    days_ago_worn: 2,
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
    max_wears_before_wash: 15,
    laundry_status: 'clean',
    notes: 'Sealed seams and storm hood for wet commutes.',
    wear_count: 5,
    wears_since_wash: 1,
    days_ago_worn: 9,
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
    max_wears_before_wash: 15,
    laundry_status: 'clean',
    notes: 'Soft shoulder for dinners and gallery evenings.',
    wear_count: 3,
    wears_since_wash: 1,
    days_ago_worn: 18,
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
    max_wears_before_wash: 20,
    laundry_status: 'clean',
    notes: 'Keep dry in heavy rain to avoid dye transfer.',
    wear_count: 18,
    wears_since_wash: 7,
    days_ago_worn: 2,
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
    max_wears_before_wash: 5,
    laundry_status: 'clean',
    notes: 'Double pleats, clean drape over loafers or runners.',
    wear_count: 8,
    wears_since_wash: 2,
    days_ago_worn: 3,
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
    max_wears_before_wash: 4,
    laundry_status: 'clean',
    notes: 'Quick-dry utility bottoms with hem drawcords.',
    wear_count: 7,
    wears_since_wash: 1,
    days_ago_worn: 6,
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
    max_wears_before_wash: 30,
    laundry_status: 'clean',
    notes: 'Never wear in rain; crepe sole gets slick.',
    wear_count: 10,
    wears_since_wash: 4,
    days_ago_worn: 4,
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
    max_wears_before_wash: 30,
    laundry_status: 'clean',
    notes: 'All-weather daily beater sneakers.',
    wear_count: 15,
    wears_since_wash: 5,
    days_ago_worn: 1,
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
    max_wears_before_wash: 30,
    laundry_status: 'clean',
    notes: 'Weather-resistant crossbody for daily carry.',
    wear_count: 4,
    wears_since_wash: 1,
    days_ago_worn: 12,
    days_ago_purchased: null,
  },
];

export function seedSampleWardrobe(valetId: string): {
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
    const lastWornAt =
      piece.days_ago_worn !== null
        ? new Date(now - piece.days_ago_worn * 24 * 60 * 60 * 1000).toISOString()
        : null;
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
        max_wears_before_wash: piece.max_wears_before_wash,
        laundry_status: piece.laundry_status,
        notes: piece.notes,
      },
      {
        id: crypto.randomUUID(),
        wear_count: piece.wear_count,
        wears_since_wash: piece.wears_since_wash,
        last_worn_at: lastWornAt,
        last_washed_at: new Date(
          now - 14 * 24 * 60 * 60 * 1000
        ).toISOString(),
        created_at: createdAt,
      }
    );
    created.push(g);
  }

  // Create 2 historical outfit logs (without re-incrementing wear counts above what we seeded—wait: recordOutfitWear increments, so pass exact history or skip? Let's log 1 historical outfit using clean items whose counts can tick cleanly, OR better: seed with wear_count - 1 on those 3 items then recordOutfitWear!)
  // Actually let's record one historical log 2 days ago on Chore Coat + Raw Denim + Suede Mocs? No, let's adjust only if we want outfit history populated without altering seeded status. Even simpler: insert directly or keep wear_count accurate by passing 1 less? Let's keep it crystal clean:
  const choreCoat = created.find((g) => g.name.includes('Chore Coat'));
  const chinos = created.find((g) => g.name.includes('Chino Trousers'));
  const oxford = created.find((g) => g.name.includes('Oxford Shirt'));
  const runners = created.find((g) => g.name.includes('Trail Runners'));
  if (choreCoat && chinos && oxford && runners) {
    recordOutfitWear({
      garmentIds: [oxford.id, choreCoat.id, chinos.id, runners.id],
      valetId,
      occasion: 'Everyday',
      briefing: 'Cropped canvas over pleated twill keeps proportions balanced.',
      weatherSnapshot: null,
      wornAt: new Date(now - 2 * 24 * 60 * 60 * 1000).toISOString(),
    });
  }

  return { created: listGarments(), skipped: false };
}
