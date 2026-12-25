import { z } from 'zod';

export const DEFAULT_GARMENT_CATEGORIES = [
  { id: 't-shirts', label: 'T-Shirts', sizePlaceholder: 'e.g. M, L, 48' },
  {
    id: 'casual-shirts',
    label: 'Casual Shirts',
    sizePlaceholder: 'e.g. M, L, 48',
  },
  {
    id: 'dress-shirts',
    label: 'Dress Shirts',
    sizePlaceholder: 'e.g. 15.5/34, M, 39',
  },
  {
    id: 'sweaters',
    label: 'Sweaters & Knitwear',
    sizePlaceholder: 'e.g. M, L, 48',
  },
  { id: 'jackets', label: 'Jackets', sizePlaceholder: 'e.g. M, L, 48' },
  { id: 'coats', label: 'Coats', sizePlaceholder: 'e.g. M, L, 48' },
  {
    id: 'suits',
    label: 'Suits & Tailoring',
    sizePlaceholder: 'e.g. 48R, 50, M',
  },
  {
    id: 'pants-shorts',
    label: 'Pants & Shorts',
    sizePlaceholder: 'e.g. 32x30, M, 48',
  },
  { id: 'activewear', label: 'Activewear', sizePlaceholder: 'e.g. M, L' },
  { id: 'underwear', label: 'Underwear & Base', sizePlaceholder: 'e.g. M, L' },
  { id: 'footwear', label: 'Footwear', sizePlaceholder: 'e.g. EU 43, US 10' },
  {
    id: 'accessories',
    label: 'Accessories',
    sizePlaceholder: 'e.g. One size, M',
  },
] as const;

export const GARMENT_CATEGORIES = [
  't-shirts',
  'casual-shirts',
  'dress-shirts',
  'sweaters',
  'jackets',
  'coats',
  'suits',
  'pants-shorts',
  'activewear',
  'underwear',
  'footwear',
  'accessories',
] as const;

export type DefaultGarmentCategory = (typeof GARMENT_CATEGORIES)[number];
export type GarmentCategory = string;

export const GarmentCategorySchema = z.string().trim().min(1).max(60);

export const CustomCategorySchema = z.object({
  id: z.string().trim().min(1).max(60),
  label: z.string().trim().min(1).max(40),
});
export type CustomCategory = z.infer<typeof CustomCategorySchema>;

export interface CategoryOption {
  id: string;
  label: string;
  isCustom: boolean;
  hidden?: boolean;
}

export const LEGACY_CATEGORY_MAP: Record<string, DefaultGarmentCategory> = {
  top: 't-shirts',
  outerwear: 'jackets',
  bottom: 'pants-shorts',
  footwear: 'footwear',
  accessory: 'accessories',
};

export function normalizeGarmentCategory(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return 't-shirts';
  const lower = trimmed.toLowerCase();
  if (lower in LEGACY_CATEGORY_MAP) {
    return LEGACY_CATEGORY_MAP[lower]!;
  }
  const builtInMatch = DEFAULT_GARMENT_CATEGORIES.find(
    (c) => c.id === lower || c.label.toLowerCase() === lower
  );
  if (builtInMatch) {
    return builtInMatch.id;
  }
  return trimmed;
}

export function slugifyCategoryLabel(label: string): string {
  const base = label
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  return base || `cat-${Date.now().toString(36)}`;
}

function titleCaseSlug(slug: string): string {
  return slug
    .split(/[-_]+/)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');
}

export function getCategoryLabel(
  categoryId: string,
  customCategories?: CustomCategory[]
): string {
  const normalized = normalizeGarmentCategory(categoryId);
  const builtIn = DEFAULT_GARMENT_CATEGORIES.find((c) => c.id === normalized);
  if (builtIn) return builtIn.label;
  const custom = customCategories?.find(
    (c) => c.id === categoryId || c.id === normalized
  );
  if (custom) return custom.label;
  return titleCaseSlug(categoryId);
}

export function getCategorySizePlaceholder(categoryId: string): string {
  const normalized = normalizeGarmentCategory(categoryId);
  const builtIn = DEFAULT_GARMENT_CATEGORIES.find((c) => c.id === normalized);
  return builtIn?.sizePlaceholder ?? 'e.g. M, L, One size';
}

export function getActiveCategories(
  settings?: {
    custom_categories?: CustomCategory[];
    hidden_categories?: string[];
  } | null
): CategoryOption[] {
  const hiddenSet = new Set(settings?.hidden_categories ?? []);
  const builtIns: CategoryOption[] = DEFAULT_GARMENT_CATEGORIES.filter(
    (c) => !hiddenSet.has(c.id)
  ).map((c) => ({
    id: c.id,
    label: c.label,
    isCustom: false,
  }));

  const seenIds = new Set(DEFAULT_GARMENT_CATEGORIES.map((c) => c.id as string));
  const customs: CategoryOption[] = [];
  for (const c of settings?.custom_categories ?? []) {
    if (!seenIds.has(c.id)) {
      seenIds.add(c.id);
      customs.push({
        id: c.id,
        label: c.label,
        isCustom: true,
      });
    }
  }

  const combined = [...builtIns, ...customs];
  if (combined.length > 0) return combined;
  return [
    {
      id: DEFAULT_GARMENT_CATEGORIES[0].id,
      label: DEFAULT_GARMENT_CATEGORIES[0].label,
      isCustom: false,
    },
  ];
}

export const GARMENT_SILHOUETTES = [
  'boxy',
  'cropped',
  'wide',
  'tailored',
  'relaxed',
] as const;
export type GarmentSilhouette = (typeof GARMENT_SILHOUETTES)[number];

export const GARMENT_WARMTHS = ['light', 'mid', 'heavy'] as const;
export type GarmentWarmth = (typeof GARMENT_WARMTHS)[number];

export const GARMENT_CARE_STATUSES = [
  'ready',
  'needs_refresh',
  'in_laundry',
] as const;
export type GarmentCareStatus = (typeof GARMENT_CARE_STATUSES)[number];

export const GARMENT_CARE_STATUS_LABELS: Record<GarmentCareStatus, string> = {
  ready: 'Ready to wear',
  needs_refresh: 'Needs refreshing',
  in_laundry: 'In laundry',
};

export function getCareStatusLabel(status: GarmentCareStatus): string {
  return GARMENT_CARE_STATUS_LABELS[status];
}

export function isGarmentWearable(
  garment: Pick<Garment, 'care_status' | 'archived'>
): boolean {
  return !garment.archived && garment.care_status !== 'in_laundry';
}

export const DEFAULT_AI_EXCLUDED_CATEGORIES = [
  'activewear',
  'underwear',
] as const;

const ACTIVE_OCCASION_REGEX =
  /\b(gym|workout|sport|sports|run|running|jog|jogging|training|hike|hiking|cycling|bike|biking|yoga|pilates|climb|climbing|tennis|padel|swim|swimming|active|activewear|athleisure|fitness|exercise|outdoors|outdoor|lounge|lounging)\b/i;

export function isActiveOccasion(occasion: string | null | undefined): boolean {
  if (!occasion) return false;
  return ACTIVE_OCCASION_REGEX.test(occasion);
}

export function filterGarmentsForAi<
  T extends Pick<Garment, 'id' | 'category'>,
>(
  garments: readonly T[],
  options: {
    excludedCategories?: readonly string[];
    includeExcluded?: boolean;
    occasion?: string;
    alwaysIncludeIds?: ReadonlySet<string>;
    matchCategory?: string;
  } = {}
): { included: T[]; excludedCount: number; excludedCategoriesUsed: string[] } {
  const excluded = new Set(
    (options.excludedCategories ?? []).map((c) => normalizeGarmentCategory(c))
  );
  if (excluded.size === 0 || options.includeExcluded) {
    return {
      included: [...garments],
      excludedCount: 0,
      excludedCategoriesUsed: [],
    };
  }

  const allowActivewear = isActiveOccasion(options.occasion);
  const normalizedMatchCategory = options.matchCategory
    ? normalizeGarmentCategory(options.matchCategory)
    : null;

  const included: T[] = [];
  const hitCategories = new Set<string>();
  let excludedCount = 0;

  for (const g of garments) {
    const normCat = normalizeGarmentCategory(g.category);
    const isFocused = options.alwaysIncludeIds?.has(g.id) ?? false;
    const isActiveMatch = allowActivewear && normCat === 'activewear';
    const isPurchaseMatch =
      normalizedMatchCategory !== null && normCat === normalizedMatchCategory;

    if (
      isFocused ||
      isActiveMatch ||
      isPurchaseMatch ||
      !excluded.has(normCat)
    ) {
      included.push(g);
    } else {
      excludedCount += 1;
      hitCategories.add(normCat);
    }
  }

  return {
    included,
    excludedCount,
    excludedCategoriesUsed: Array.from(hitCategories),
  };
}

export function normalizeCareStatus(
  careStatus?: string | null,
  legacyLaundryStatus?: string | null
): GarmentCareStatus {
  if (
    careStatus === 'ready' ||
    careStatus === 'needs_refresh' ||
    careStatus === 'in_laundry'
  ) {
    return careStatus;
  }
  if (legacyLaundryStatus === 'needs_wash') {
    return 'in_laundry';
  }
  return 'ready';
}

export const AVATAR_STATES = [
  'default',
  'weather_rain',
  'laundry_alert',
  'approved',
  'judging',
] as const;
export type AvatarState = (typeof AVATAR_STATES)[number];

export const TEMP_UNITS = ['C', 'F'] as const;
export type TempUnit = (typeof TEMP_UNITS)[number];

export const CHAT_MODES = ['chat', 'packing', 'purchase_check'] as const;
export type ChatMode = (typeof CHAT_MODES)[number];

export const GEMINI_HELIUM_MODEL_ID = 'gemini-4-helium' as const;
export const GEMINI_NEON_MODEL_ID = 'gemini-4-neon' as const;

export const LLM_PROVIDERS = [
  'openai',
  'gemini',
  'anthropic',
  'ollama',
  'openai-compatible',
] as const;
export type LlmProviderId = (typeof LLM_PROVIDERS)[number];

export const LLM_MODEL_MODES = ['default', 'gemini_neon'] as const;
export type LlmModelMode = (typeof LLM_MODEL_MODES)[number];
export const LlmModelModeSchema = z.enum(LLM_MODEL_MODES);

export const LlmModelIdSchema = z.string().trim().min(1).max(120);

export const LlmModelOptionSchema = z.object({
  id: z.string(),
  label: z.string(),
  provider: z.enum(LLM_PROVIDERS),
  mode: LlmModelModeSchema,
  supports_thinking: z.boolean().default(false),
  is_env_default: z.boolean().optional(),
  available: z.boolean().default(true),
});
export type LlmModelOption = z.infer<typeof LlmModelOptionSchema>;

export const GEMINI_NEON_THINKING_LEVELS = ['low', 'medium', 'high'] as const;
export type GeminiNeonThinkingLevel =
  (typeof GEMINI_NEON_THINKING_LEVELS)[number];
export const GeminiNeonThinkingLevelSchema = z.enum(
  GEMINI_NEON_THINKING_LEVELS
);

export const GARMENT_CONDITIONS = [
  'new_with_tags',
  'new_without_tags',
  'very_good',
  'good',
  'satisfactory',
] as const;
export type GarmentCondition = (typeof GARMENT_CONDITIONS)[number];

export const GARMENT_CONDITION_LABELS: Record<GarmentCondition, string> = {
  new_with_tags: 'New with tags',
  new_without_tags: 'New without tags',
  very_good: 'Very good',
  good: 'Good',
  satisfactory: 'Satisfactory',
};

export function getConditionLabel(
  condition: GarmentCondition | null | undefined
): string | null {
  if (!condition) return null;
  return GARMENT_CONDITION_LABELS[condition] ?? null;
}

export const CURRENCY_OPTIONS = [
  { code: 'EUR', symbol: '€', label: 'Euro (€)' },
  { code: 'GBP', symbol: '£', label: 'British Pound (£)' },
  { code: 'USD', symbol: '$', label: 'US Dollar ($)' },
  { code: 'PLN', symbol: 'zł', label: 'Polish Złoty (zł)' },
  { code: 'SEK', symbol: 'kr', label: 'Swedish Krona (kr)' },
  { code: 'DKK', symbol: 'kr', label: 'Danish Krone (kr)' },
  { code: 'CHF', symbol: 'CHF', label: 'Swiss Franc (CHF)' },
  { code: 'CZK', symbol: 'Kč', label: 'Czech Koruna (Kč)' },
  { code: 'JPY', symbol: '¥', label: 'Japanese Yen (¥)' },
  { code: 'CAD', symbol: 'CA$', label: 'Canadian Dollar (CA$)' },
  { code: 'AUD', symbol: 'A$', label: 'Australian Dollar (A$)' },
] as const;

export const CURRENCY_CODES = [
  'EUR',
  'GBP',
  'USD',
  'PLN',
  'SEK',
  'DKK',
  'CHF',
  'CZK',
  'JPY',
  'CAD',
  'AUD',
] as const;
export type CurrencyCode = (typeof CURRENCY_CODES)[number];

const HttpUrlString = z
  .string()
  .trim()
  .max(1000)
  .refine((val) => /^https?:\/\//i.test(val), 'Must be an http(s) URL');

export const ValetThemeSchema = z.object({
  bg: z.string(),
  surface: z.string(),
  ink: z.string(),
  accent: z.string(),
  accentInk: z.string().optional(),
});
export type ValetTheme = z.infer<typeof ValetThemeSchema>;

export const ValetMicrocopySchema = z.object({
  loading: z.string(),
  chat_loading: z.string().optional(),
  empty_closet: z.string(),
  error: z.string(),
  laundry_alert: z.string(),
  refresh_alert: z.string().optional(),
  call_in_greeting: z.string(),
  packing_intro: z.string(),
  purchase_intro: z.string(),
  chat_greeting: z.string().optional(),
  chat_starters: z.array(z.string()).max(4).optional(),
});
export type ValetMicrocopy = z.infer<typeof ValetMicrocopySchema>;

export const ValetPublicConfigSchema = z.object({
  id: z.string(),
  name: z.string(),
  tagline: z.string(),
  theme: ValetThemeSchema,
  microcopy: ValetMicrocopySchema,
  avatar_path: z.string(),
  direction_notes: z.string().default(''),
  hidden: z.boolean().default(false),
});
export type ValetPublicConfig = z.infer<typeof ValetPublicConfigSchema>;

export const ValetPreferenceSchema = z.object({
  valet_id: z.string(),
  direction_notes: z.string(),
  hidden: z.boolean(),
  updated_at: z.string().nullable(),
});
export type ValetPreference = z.infer<typeof ValetPreferenceSchema>;

export const UpdateValetPreferenceSchema = z.object({
  direction_notes: z.string().trim().max(600).optional(),
  hidden: z.boolean().optional(),
});
export type UpdateValetPreferenceInput = z.infer<
  typeof UpdateValetPreferenceSchema
>;

export const ValetPreferenceDetailSchema = z.object({
  preference: ValetPreferenceSchema,
  base_persona: z.string(),
});
export type ValetPreferenceDetail = z.infer<typeof ValetPreferenceDetailSchema>;

export const OptionalSizeSchema = z
  .string()
  .trim()
  .max(40)
  .transform((val) => (val === '' ? null : val))
  .nullable()
  .optional();

export const OptionalBrandSchema = z
  .string()
  .trim()
  .max(80)
  .transform((val) => (val === '' ? null : val))
  .nullable()
  .optional();

export function isValidIsoDate(val: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(val)) return false;
  const [yearStr, monthStr, dayStr] = val.split('-');
  const year = Number(yearStr);
  const month = Number(monthStr);
  const day = Number(dayStr);
  if (year < 1900 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) {
    return false;
  }
  const dt = new Date(Date.UTC(year, month - 1, day));
  return (
    dt.getUTCFullYear() === year &&
    dt.getUTCMonth() === month - 1 &&
    dt.getUTCDate() === day
  );
}

export const OptionalPurchaseDateSchema = z
  .string()
  .trim()
  .transform((val) => (val === '' ? null : val))
  .nullable()
  .optional()
  .refine((val) => val === undefined || val === null || isValidIsoDate(val), {
    message: 'Purchase date must be a valid YYYY-MM-DD date',
  });

export const OptionalPurchasePriceSchema = z
  .number()
  .finite()
  .min(0)
  .max(1000000)
  .transform((val) => Math.round(val * 100) / 100)
  .nullable()
  .optional();

export const OptionalConditionSchema = z
  .enum(GARMENT_CONDITIONS)
  .nullable()
  .optional();

export const OptionalStoreUrlSchema = z
  .string()
  .trim()
  .max(1000)
  .transform((val) => (val === '' ? null : val))
  .nullable()
  .optional()
  .refine(
    (val) => {
      if (val === undefined || val === null) return true;
      try {
        const parsed = new URL(val);
        return parsed.protocol === 'http:' || parsed.protocol === 'https:';
      } catch {
        return false;
      }
    },
    { message: 'Store URL must be a valid http:// or https:// URL' }
  );

export const MAX_GARMENT_PHOTOS = 20;
export const MAX_GARMENT_IMAGE_BYTES = 20 * 1024 * 1024;
export const LOW_RES_PHOTO_THRESHOLD_PX = 800;

export const GarmentPhotoSchema = z.object({
  id: z.string(),
  garment_id: z.string(),
  image_path: z.string(),
  thumb_path: z.string(),
  position: z.number().int().nonnegative(),
  width: z.number().int().positive().nullable(),
  height: z.number().int().positive().nullable(),
  size_bytes: z.number().int().nonnegative().nullable(),
  created_at: z.string(),
});
export type GarmentPhoto = z.infer<typeof GarmentPhotoSchema>;

export const ReorderGarmentPhotosRequestSchema = z.object({
  photo_ids: z.array(z.string().trim().min(1).max(120)).max(MAX_GARMENT_PHOTOS),
});
export type ReorderGarmentPhotosRequest = z.infer<
  typeof ReorderGarmentPhotosRequestSchema
>;

export const GarmentSchema = z.object({
  id: z.string(),
  name: z.string(),
  brand: z.string().nullable(),
  category: GarmentCategorySchema,
  silhouette: z.enum(GARMENT_SILHOUETTES),
  fabric: z.string(),
  warmth: z.enum(GARMENT_WARMTHS),
  weather_sensitive: z.boolean(),
  colors: z.array(z.string()),
  size: z.string().nullable(),
  store_url: z.string().nullable(),
  purchase_date: z.string().nullable(),
  purchase_price: z.number().nullable(),
  condition: z.enum(GARMENT_CONDITIONS).nullable(),
  image_path: z.string().nullable(),
  thumb_path: z.string().nullable(),
  photos: z.array(GarmentPhotoSchema).default([]),
  care_status: z.enum(GARMENT_CARE_STATUSES).default('ready'),
  notes: z.string().nullable(),
  description: z.string().nullable(),
  archived: z.boolean(),
  created_at: z.string(),
  updated_at: z.string(),
});
export type Garment = z.infer<typeof GarmentSchema>;

export const CreateGarmentSchema = z.object({
  name: z.string().trim().min(1).max(120),
  brand: OptionalBrandSchema,
  category: GarmentCategorySchema,
  silhouette: z.enum(GARMENT_SILHOUETTES).default('relaxed'),
  fabric: z.string().trim().min(1).max(120),
  warmth: z.enum(GARMENT_WARMTHS).default('mid'),
  weather_sensitive: z.boolean().default(false),
  colors: z.array(z.string().trim().min(1).max(40)).max(8).default([]),
  size: OptionalSizeSchema,
  store_url: OptionalStoreUrlSchema,
  purchase_date: OptionalPurchaseDateSchema,
  purchase_price: OptionalPurchasePriceSchema,
  condition: OptionalConditionSchema,
  care_status: z.enum(GARMENT_CARE_STATUSES).default('ready'),
  notes: z.string().trim().max(500).nullable().optional(),
  description: z.string().trim().max(800).nullable().optional(),
});
export type CreateGarmentInput = z.infer<typeof CreateGarmentSchema>;

export const UpdateGarmentSchema = CreateGarmentSchema.partial().extend({
  archived: z.boolean().optional(),
});
export type UpdateGarmentInput = z.infer<typeof UpdateGarmentSchema>;

export const OCCASION_GROUPS = [
  'Daily & Active',
  'Casual & Work',
  'Evening & Dressy',
] as const;
export type OccasionGroup = (typeof OCCASION_GROUPS)[number];

export interface OccasionOption {
  readonly name: DefaultOccasion;
  readonly description: string;
  readonly group: OccasionGroup;
}

export const DEFAULT_OCCASIONS = [
  'Everyday',
  'Lounge',
  'Gym',
  'Outdoors',
  'Traveling',
  'Casual',
  'Smart Casual',
  'Office',
  'Business Formal',
  'Date Night',
  'Cocktail',
  'Formal',
] as const;
export type DefaultOccasion = (typeof DEFAULT_OCCASIONS)[number];

export const DEFAULT_OCCASION_OPTIONS: readonly OccasionOption[] = [
  {
    name: 'Everyday',
    description: 'Errands, casual routines & WFH',
    group: 'Daily & Active',
  },
  {
    name: 'Lounge',
    description: 'Sleepwear & relaxing at home',
    group: 'Daily & Active',
  },
  {
    name: 'Gym',
    description: 'Workouts, activewear & athleisure',
    group: 'Daily & Active',
  },
  {
    name: 'Outdoors',
    description: 'Hiking, utility & rainy/cold days',
    group: 'Daily & Active',
  },
  {
    name: 'Traveling',
    description: 'Flights, road trips & comfort-first layers',
    group: 'Daily & Active',
  },
  {
    name: 'Casual',
    description: 'Weekend hangs & casual dining',
    group: 'Casual & Work',
  },
  {
    name: 'Smart Casual',
    description: 'Brunch, nice dinners & polished casual',
    group: 'Casual & Work',
  },
  {
    name: 'Office',
    description: 'Business casual & everyday workwear',
    group: 'Casual & Work',
  },
  {
    name: 'Business Formal',
    description: 'Suits, interviews & presentations',
    group: 'Casual & Work',
  },
  {
    name: 'Date Night',
    description: 'Going out, bars & evening plans',
    group: 'Evening & Dressy',
  },
  {
    name: 'Cocktail',
    description: 'Semi-formal parties & receptions',
    group: 'Evening & Dressy',
  },
  {
    name: 'Formal',
    description: 'Black tie, galas & formal weddings',
    group: 'Evening & Dressy',
  },
];

export function getOccasionDescription(
  occasion: string | null | undefined
): string | undefined {
  if (!occasion) return undefined;
  const trimmed = occasion.trim().toLowerCase();
  const match = DEFAULT_OCCASION_OPTIONS.find(
    (o) => o.name.toLowerCase() === trimmed
  );
  return match?.description;
}

export const RAIN_EXPOSURE_LEVELS = ['avoid', 'light', 'heavy'] as const;
export type RainExposureLevel = (typeof RAIN_EXPOSURE_LEVELS)[number];
export const RainExposureLevelSchema = z.enum(RAIN_EXPOSURE_LEVELS);

export const DAY_WINDOWS = ['all_day', 'morning', 'afternoon', 'evening'] as const;
export type DayWindow = (typeof DAY_WINDOWS)[number];
export const DayWindowSchema = z.enum(DAY_WINDOWS);

export const DAY_WINDOW_RANGES: Record<
  DayWindow,
  { startHour: number; endHour: number; label: string; shortRange: string }
> = {
  all_day: { startHour: 0, endHour: 23, label: 'All day', shortRange: '00–24h' },
  morning: { startHour: 6, endHour: 12, label: 'Morning', shortRange: '06–12h' },
  afternoon: {
    startHour: 12,
    endHour: 18,
    label: 'Afternoon',
    shortRange: '12–18h',
  },
  evening: { startHour: 18, endHour: 23, label: 'Evening', shortRange: '18–24h' },
};

export const OUTFIT_COUNT_OPTIONS = [1, 2, 3] as const;
export type OutfitCount = (typeof OUTFIT_COUNT_OPTIONS)[number];
export const OutfitCountSchema = z.union([
  z.literal(1),
  z.literal(2),
  z.literal(3),
]);

export const WeatherHourlyPointSchema = z.object({
  time: z.string(),
  hour: z.number().int().min(0).max(23),
  temperature: z.number(),
  precipitation_mm: z.number().nonnegative(),
  precipitation_prob: z.number().min(0).max(100),
  weather_code: z.number().int(),
});
export type WeatherHourlyPoint = z.infer<typeof WeatherHourlyPointSchema>;

export const WeatherDailyForecastSchema = z.object({
  date: z.string(),
  temp_max: z.number(),
  temp_min: z.number(),
  precipitation_prob: z.number(),
  precipitation_sum_mm: z.number().nonnegative().optional(),
  wind_speed_max: z.number().nonnegative().optional(),
  weather_code: z.number(),
  condition: z.string(),
  is_rainy: z.boolean(),
});
export type WeatherDailyForecast = z.infer<typeof WeatherDailyForecastSchema>;

export const WeatherSnapshotSchema = z.object({
  location_name: z.string(),
  latitude: z.number(),
  longitude: z.number(),
  unit: z.enum(TEMP_UNITS),
  date: z.string().optional(),
  is_today: z.boolean().optional(),
  temperature: z.number(),
  apparent_temperature: z.number(),
  temp_min: z.number(),
  temp_max: z.number(),
  precipitation_mm: z.number(),
  precipitation_prob: z.number(),
  precipitation_sum_mm: z.number().nonnegative().optional(),
  wind_speed: z.number(),
  weather_code: z.number(),
  condition: z.string(),
  is_rainy: z.boolean(),
  is_cold: z.boolean(),
  is_hot: z.boolean(),
  is_windy: z.boolean(),
  fetched_at: z.string(),
  daily: z.array(WeatherDailyForecastSchema).optional(),
  hourly: z.array(WeatherHourlyPointSchema).optional(),
});
export type WeatherSnapshot = z.infer<typeof WeatherSnapshotSchema>;

export interface WeatherWindowSummary {
  dayWindow: DayWindow;
  tempMin: number;
  tempMax: number;
  totalMm: number;
  peakMm: number;
  maxProb: number;
  rainyWindows: string[];
  hasRain: boolean;
  suggestedExposure: RainExposureLevel;
}

function formatHour(hour: number): string {
  return `${String(hour).padStart(2, '0')}:00`;
}

export function summarizeWeatherWindow(
  weather: WeatherSnapshot,
  dayWindow: DayWindow = 'all_day'
): WeatherWindowSummary {
  const range = DAY_WINDOW_RANGES[dayWindow];
  const points = (weather.hourly ?? []).filter(
    (p) => p.hour >= range.startHour && p.hour <= range.endHour
  );

  if (points.length === 0) {
    const totalMm =
      Math.round(
        (weather.precipitation_sum_mm ?? weather.precipitation_mm) * 10
      ) / 10;
    const peakMm = Math.round(weather.precipitation_mm * 10) / 10;
    const maxProb = Math.round(weather.precipitation_prob);
    const hasRain = weather.is_rainy || totalMm >= 0.2 || maxProb >= 40;
    const suggestedExposure: RainExposureLevel =
      peakMm >= 2.0 || totalMm >= 5.0
        ? 'heavy'
        : hasRain
        ? 'light'
        : 'avoid';

    return {
      dayWindow,
      tempMin: weather.temp_min,
      tempMax: weather.temp_max,
      totalMm,
      peakMm,
      maxProb,
      rainyWindows: [],
      hasRain,
      suggestedExposure,
    };
  }

  let tempMin = Infinity;
  let tempMax = -Infinity;
  let totalRaw = 0;
  let peakRaw = 0;
  let maxProb = 0;

  for (const p of points) {
    if (p.temperature < tempMin) tempMin = p.temperature;
    if (p.temperature > tempMax) tempMax = p.temperature;
    totalRaw += p.precipitation_mm;
    if (p.precipitation_mm > peakRaw) peakRaw = p.precipitation_mm;
    if (p.precipitation_prob > maxProb) maxProb = p.precipitation_prob;
  }

  const totalMm = Math.round(totalRaw * 10) / 10;
  const peakMm = Math.round(peakRaw * 10) / 10;
  maxProb = Math.round(maxProb);

  // Group contiguous rainy hours
  const rainyWindows: string[] = [];
  let winStart: number | null = null;
  let winEnd = 0;
  let winMm = 0;
  let winMaxProb = 0;

  const flushWindow = () => {
    if (winStart === null) return;
    const endLabel = winEnd === 23 ? '24:00' : formatHour(winEnd + 1);
    const mmRounded = Math.round(winMm * 10) / 10;
    const mmPart = mmRounded > 0 ? `${mmRounded} mm, ` : '';
    rainyWindows.push(
      `${formatHour(winStart)}–${endLabel} (${mmPart}${Math.round(winMaxProb)}%)`
    );
    winStart = null;
    winMm = 0;
    winMaxProb = 0;
  };

  for (const p of points) {
    const isHourRainy = p.precipitation_mm >= 0.2 || p.precipitation_prob >= 40;
    if (isHourRainy) {
      if (winStart === null) {
        winStart = p.hour;
        winEnd = p.hour;
        winMm = p.precipitation_mm;
        winMaxProb = p.precipitation_prob;
      } else if (p.hour === winEnd + 1) {
        winEnd = p.hour;
        winMm += p.precipitation_mm;
        if (p.precipitation_prob > winMaxProb) winMaxProb = p.precipitation_prob;
      } else {
        flushWindow();
        winStart = p.hour;
        winEnd = p.hour;
        winMm = p.precipitation_mm;
        winMaxProb = p.precipitation_prob;
      }
    } else {
      flushWindow();
    }
  }
  flushWindow();

  const hasRain = totalMm >= 0.5 || maxProb >= 45;
  const suggestedExposure: RainExposureLevel =
    peakMm >= 2.0 || totalMm >= 5.0
      ? 'heavy'
      : totalMm >= 0.5 || maxProb >= 45
      ? 'light'
      : 'avoid';

  return {
    dayWindow,
    tempMin: Math.round(tempMin),
    tempMax: Math.round(tempMax),
    totalMm,
    peakMm,
    maxProb,
    rainyWindows,
    hasRain,
    suggestedExposure,
  };
}

export const GeocodingResultSchema = z.object({
  id: z.number(),
  name: z.string(),
  country: z.string().optional(),
  admin1: z.string().optional(),
  latitude: z.number(),
  longitude: z.number(),
  label: z.string(),
});
export type GeocodingResult = z.infer<typeof GeocodingResultSchema>;

export const OutfitRecommendationSchema = z.object({
  id: z.string(),
  title: z.string(),
  occasion: z.string(),
  garment_ids: z.array(z.string()),
  garments: z.array(GarmentSchema).optional(),
  briefing: z.string(),
  avatar_state: z.enum(AVATAR_STATES),
});
export type OutfitRecommendation = z.infer<typeof OutfitRecommendationSchema>;

export const AI_TRACE_FEATURES = [
  'chat',
  'daily_pull',
  'packing',
  'purchase_check',
  'import_url',
  'draft_description',
] as const;
export type AiTraceFeature = (typeof AI_TRACE_FEATURES)[number];

export const AiRequestImageTraceSchema = z.object({
  label: z.string(),
  source: z.enum(['garment_photo', 'linked_product', 'uploaded', 'scraped']),
  garment_id: z.string().optional(),
  preview_url: z.string().optional(),
  mime: z.string(),
  approx_kb: z.number().nonnegative(),
});
export type AiRequestImageTrace = z.infer<typeof AiRequestImageTraceSchema>;

export const AiRequestContextSectionSchema = z.object({
  key: z.string(),
  label: z.string(),
  summary: z.string(),
  char_count: z.number().int().nonnegative().optional(),
});
export type AiRequestContextSection = z.infer<
  typeof AiRequestContextSectionSchema
>;

export const AiRequestStepTraceSchema = z.object({
  step: z.number().int().positive(),
  name: z.string(),
  provider: z.string(),
  model: z.string(),
  elapsed_ms: z.number().int().nonnegative(),
  fell_back_to_text: z.boolean().optional(),
  images: z.array(AiRequestImageTraceSchema),
  context_sections: z.array(AiRequestContextSectionSchema),
  system_prompt_chars: z.number().int().nonnegative(),
  user_payload_chars: z.number().int().nonnegative(),
  system_prompt: z.string().optional(),
  user_payload: z.string().optional(),
});
export type AiRequestStepTrace = z.infer<typeof AiRequestStepTraceSchema>;

export const AiRequestTraceSchema = z.object({
  feature: z.enum(AI_TRACE_FEATURES),
  total_elapsed_ms: z.number().int().nonnegative(),
  total_images: z.number().int().nonnegative(),
  steps: z.array(AiRequestStepTraceSchema),
});
export type AiRequestTrace = z.infer<typeof AiRequestTraceSchema>;

export const DailyPullResponseSchema = z.object({
  date_key: z.string(),
  valet_id: z.string(),
  occasion: z.string(),
  weather: WeatherSnapshotSchema,
  recommendations: z.array(OutfitRecommendationSchema),
  source: z.enum(['llm', 'local_fallback', 'none']),
  avatar_state: z.enum(AVATAR_STATES),
  summary_line: z.string(),
  created_at: z.string(),
  needs_generation: z.boolean().optional(),
  available_count: z.number().int().nonnegative().optional(),
  total_count: z.number().int().nonnegative().optional(),
  cached_occasions: z.array(z.string()).optional(),
  llm_model: z.string().nullable().optional(),
  ai_trace: AiRequestTraceSchema.nullable().optional(),
  selected_recommendation_id: z.string().nullable().optional(),
  rain_exposure: RainExposureLevelSchema.optional(),
  day_window: DayWindowSchema.optional(),
  outfit_count: OutfitCountSchema.optional(),
  extra_note: z.string().nullable().optional(),
});
export type DailyPullResponse = z.infer<typeof DailyPullResponseSchema>;

export const CareSummarySchema = z.object({
  in_laundry: z.array(GarmentSchema),
  needs_refresh: z.array(GarmentSchema),
  ready_count: z.number().int().nonnegative(),
  available_count: z.number().int().nonnegative(),
  total_count: z.number().int().nonnegative(),
});
export type CareSummary = z.infer<typeof CareSummarySchema>;

export const AppSettingsSchema = z.object({
  primary_valet_id: z.string().nullable(),
  location_name: z.string(),
  latitude: z.number(),
  longitude: z.number(),
  temp_unit: z.enum(TEMP_UNITS),
  currency: z.enum(CURRENCY_CODES).default('EUR'),
  onboarding_completed: z.boolean(),
  custom_occasions: z.array(z.string().trim().min(1).max(120)).max(12).default([]),
  custom_categories: z.array(CustomCategorySchema).max(24).default([]),
  hidden_categories: z.array(z.string().trim().min(1).max(60)).max(24).default([]),
  ai_excluded_categories: z
    .array(z.string().trim().min(1).max(60))
    .max(24)
    .default([...DEFAULT_AI_EXCLUDED_CATEGORIES]),
  llm_default_mode: LlmModelModeSchema.default('default'),
  llm_default_model: LlmModelIdSchema.nullable().optional(),
  gemini_neon_thinking_level: GeminiNeonThinkingLevelSchema.default('medium'),
  llm_configured: z.boolean().optional(),
  llm_provider: z.string().optional(),
  llm_model: z.string().optional(),
  llm_env_provider: z.string().optional(),
  llm_env_model: z.string().optional(),
  llm_env_configured: z.boolean().optional(),
  llm_model_options: z.array(LlmModelOptionSchema).optional(),
  gemini_neon_available: z.boolean().optional(),
  updated_at: z.string(),
});
export type AppSettings = z.infer<typeof AppSettingsSchema>;

export const UpdateSettingsSchema = z.object({
  primary_valet_id: z.string().min(1).optional(),
  location_name: z.string().trim().min(1).max(120).optional(),
  latitude: z.number().min(-90).max(90).optional(),
  longitude: z.number().min(-180).max(180).optional(),
  temp_unit: z.enum(TEMP_UNITS).optional(),
  currency: z.enum(CURRENCY_CODES).optional(),
  onboarding_completed: z.boolean().optional(),
  custom_occasions: z.array(z.string().trim().min(1).max(120)).max(12).optional(),
  custom_categories: z.array(CustomCategorySchema).max(24).optional(),
  hidden_categories: z.array(z.string().trim().min(1).max(60)).max(24).optional(),
  ai_excluded_categories: z
    .array(z.string().trim().min(1).max(60))
    .max(24)
    .optional(),
  llm_default_mode: LlmModelModeSchema.optional(),
  llm_default_model: LlmModelIdSchema.nullable().optional(),
  gemini_neon_thinking_level: GeminiNeonThinkingLevelSchema.optional(),
});
export type UpdateSettingsInput = z.infer<typeof UpdateSettingsSchema>;

export const PackingRequestSchema = z.object({
  valet_id: z.string().optional(),
  destination: z.string().trim().min(1).max(120),
  latitude: z.number().optional(),
  longitude: z.number().optional(),
  days: z.number().int().min(1).max(21),
  occasion: z.string().trim().min(1).max(120).default('General travel'),
  llm_mode: LlmModelModeSchema.optional(),
});
export type PackingRequest = z.infer<typeof PackingRequestSchema>;

export const PackingResponseSchema = z.object({
  valet_id: z.string(),
  destination: z.string(),
  days: z.number().int(),
  weather_summary: z.string(),
  briefing: z.string(),
  avatar_state: z.enum(AVATAR_STATES),
  packing_items: z.array(
    z.object({
      garment: GarmentSchema,
      reason: z.string(),
    })
  ),
  day_plans: z.array(
    z.object({
      day: z.number().int(),
      label: z.string(),
      garment_ids: z.array(z.string()),
      notes: z.string(),
    })
  ),
  source: z.enum(['llm', 'local_fallback']),
  model: z.string().optional(),
  ai_trace: AiRequestTraceSchema.nullable().optional(),
});
export type PackingResponse = z.infer<typeof PackingResponseSchema>;

export const BackupImageSchema = z.object({
  mime: z.string().min(1).max(64),
  data: z.string().min(1),
});
export type BackupImage = z.infer<typeof BackupImageSchema>;

export const PurchaseCheckRequestSchema = z.object({
  valet_id: z.string().optional(),
  name: z.string().trim().min(1).max(120),
  category: GarmentCategorySchema,
  silhouette: z.enum(GARMENT_SILHOUETTES).optional(),
  fabric: z.string().trim().max(120).optional(),
  color: z.string().trim().max(60).optional(),
  notes: z.string().trim().max(400).optional(),
  brand: z.string().trim().max(80).optional(),
  price: z.number().finite().min(0).max(1000000).nullable().optional(),
  currency: z.string().trim().max(12).optional(),
  store_url: OptionalStoreUrlSchema,
  description: z.string().trim().max(1000).optional(),
  image: BackupImageSchema.nullable().optional(),
  llm_mode: LlmModelModeSchema.optional(),
});
export type PurchaseCheckRequest = z.infer<typeof PurchaseCheckRequestSchema>;

export const PurchaseCheckResponseSchema = z.object({
  valet_id: z.string(),
  verdict: z.enum(['PASS_DUPLICATE', 'CONSIDER', 'GENUINE_GAP']),
  headline: z.string(),
  reasoning: z.string(),
  avatar_state: z.enum(AVATAR_STATES),
  similar_garments: z.array(GarmentSchema),
  source: z.enum(['llm', 'local_fallback']),
  model: z.string().optional(),
  ai_trace: AiRequestTraceSchema.nullable().optional(),
});
export type PurchaseCheckResponse = z.infer<typeof PurchaseCheckResponseSchema>;

export const MAX_CHAT_ATTACHED_GARMENTS = 12;
export const MAX_CHAT_VISION_IMAGES = 6;
export const MAX_CHAT_PRODUCT_URLS = 3;

export const CHAT_LINKED_PRODUCT_STATUSES = ['ok', 'blocked', 'failed'] as const;
export type ChatLinkedProductStatus = (typeof CHAT_LINKED_PRODUCT_STATUSES)[number];

export const CHAT_LINKED_PRODUCT_ERROR_CODES = [
  'INVALID_URL',
  'BLOCKED',
  'TIMEOUT',
  'UNREACHABLE',
  'UNSUPPORTED_CONTENT',
  'EMPTY_CONTENT',
] as const;
export type ChatLinkedProductErrorCode =
  (typeof CHAT_LINKED_PRODUCT_ERROR_CODES)[number];

export const ChatLinkedProductSchema = z.object({
  url: z.string().min(1).max(2000),
  final_url: z.string().max(2000).nullable().optional(),
  hostname: z.string().min(1).max(255),
  status: z.enum(CHAT_LINKED_PRODUCT_STATUSES),
  error_code: z.enum(CHAT_LINKED_PRODUCT_ERROR_CODES).nullable().optional(),
  error_message: z.string().max(400).nullable().optional(),
  title: z.string().max(240).nullable().optional(),
  brand: z.string().max(120).nullable().optional(),
  price: z.number().nullable().optional(),
  currency: z.string().max(12).nullable().optional(),
  category: z.string().max(120).nullable().optional(),
  material: z.string().max(200).nullable().optional(),
  colors: z.array(z.string().max(60)).max(12).optional(),
  description: z.string().max(1000).nullable().optional(),
  excerpt: z.string().max(3000).nullable().optional(),
  image_path: z.string().max(500).nullable().optional(),
  source_image_url: z.string().max(2000).nullable().optional(),
  scraped_at: z.string(),
});
export type ChatLinkedProduct = z.infer<typeof ChatLinkedProductSchema>;

export function extractUrlsFromText(
  text: string,
  maxUrls = MAX_CHAT_PRODUCT_URLS
): string[] {
  if (!text || maxUrls <= 0) return [];
  const matches = text.match(/https?:\/\/[^\s<>]+/gi);
  if (!matches) return [];

  const seen = new Set<string>();
  const out: string[] = [];

  for (const raw of matches) {
    let candidate = raw;
    while (candidate.length > 0) {
      const trimmedPunct = candidate.replace(/[.,;:!?'"”’\]>}…]+$/, '');
      if (trimmedPunct !== candidate) {
        candidate = trimmedPunct;
        continue;
      }
      if (candidate.endsWith(')')) {
        const openCount = (candidate.match(/\(/g) ?? []).length;
        const closeCount = (candidate.match(/\)/g) ?? []).length;
        if (closeCount > openCount) {
          candidate = candidate.slice(0, -1);
          continue;
        }
      }
      break;
    }

    if (!candidate) continue;
    try {
      const parsed = new URL(candidate);
      if (
        (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') ||
        !parsed.hostname
      ) {
        continue;
      }
      if (seen.has(candidate)) continue;
      seen.add(candidate);
      out.push(candidate);
      if (out.length >= maxUrls) break;
    } catch {
      // Ignore malformed URL-like tokens
    }
  }

  return out;
}

export const ChatSuggestedOutfitSchema = z.object({
  title: z.string().trim().min(1).max(120),
  occasion: z.string().trim().min(1).max(120).default('Everyday'),
  garment_ids: z.array(z.string().trim().min(1)).min(2),
  garments: z.array(GarmentSchema).optional(),
  briefing: z.string().trim().max(600).optional(),
});
export type ChatSuggestedOutfit = z.infer<typeof ChatSuggestedOutfitSchema>;

export const ChatOutfitContextSchema = z.object({
  recommendation_id: z.string().trim().min(1).max(120).optional(),
  title: z.string().trim().min(1).max(120),
  occasion: z.string().trim().min(1).max(120),
  date_key: z
    .string()
    .refine(isValidIsoDate, 'Date must be a valid YYYY-MM-DD date')
    .optional(),
  briefing: z.string().trim().max(1200).optional(),
  weather_summary: z.string().trim().max(300).optional(),
  day_window: DayWindowSchema.optional(),
  rain_exposure: RainExposureLevelSchema.optional(),
  extra_note: z.string().trim().max(240).optional(),
  source_valet_id: z.string().trim().min(1).max(80).optional(),
});
export type ChatOutfitContext = z.infer<typeof ChatOutfitContextSchema>;

export const ChatSessionSchema = z.object({
  id: z.string(),
  valet_id: z.string(),
  mode: z.enum(CHAT_MODES),
  title: z.string(),
  metadata: z.record(z.unknown()).nullable(),
  llm_mode: LlmModelModeSchema.nullable().optional(),
  focus_garment_ids: z.array(z.string()).optional(),
  focus_garments: z.array(GarmentSchema).optional(),
  outfit_context: ChatOutfitContextSchema.nullable().optional(),
  created_at: z.string(),
  updated_at: z.string(),
  message_count: z.number().int().nonnegative().optional(),
  last_message_preview: z.string().nullable().optional(),
});
export type ChatSession = z.infer<typeof ChatSessionSchema>;

export const CreateChatSessionRequestSchema = z.object({
  valet_id: z.string().optional(),
  mode: z.enum(CHAT_MODES).default('chat'),
  title: z.string().trim().min(1).max(120).optional(),
  llm_mode: LlmModelModeSchema.optional(),
  focus_garment_ids: z
    .array(z.string().trim().min(1).max(120))
    .max(MAX_CHAT_ATTACHED_GARMENTS)
    .optional(),
  outfit_context: ChatOutfitContextSchema.nullable().optional(),
});
export type CreateChatSessionRequest = z.infer<
  typeof CreateChatSessionRequestSchema
>;

export const UpdateChatSessionSchema = z
  .object({
    title: z.string().trim().min(1).max(120).optional(),
    llm_mode: LlmModelModeSchema.nullable().optional(),
    focus_garment_ids: z
      .array(z.string().trim().min(1).max(120))
      .max(MAX_CHAT_ATTACHED_GARMENTS)
      .optional(),
  })
  .refine(
    (data) =>
      data.title !== undefined ||
      data.focus_garment_ids !== undefined ||
      data.llm_mode !== undefined,
    {
      message: 'Provide a title, focus_garment_ids, or llm_mode to update',
    }
  );
export type UpdateChatSessionInput = z.infer<typeof UpdateChatSessionSchema>;

export const SendChatMessageRequestSchema = z.object({
  content: z.string().trim().min(1).max(4000),
  valet_id: z.string().optional(),
  llm_mode: LlmModelModeSchema.optional(),
  attached_garment_ids: z
    .array(z.string().trim().min(1).max(120))
    .max(MAX_CHAT_ATTACHED_GARMENTS)
    .optional(),
  ignored_urls: z.array(z.string().trim().min(1).max(2000)).max(10).optional(),
  include_photos: z.boolean().optional(),
  reuse_user_message_id: z.string().trim().min(1).max(120).optional(),
});
export type SendChatMessageRequest = z.infer<
  typeof SendChatMessageRequestSchema
>;

export const ChatMessageSchema = z.object({
  id: z.string(),
  session_id: z.string(),
  role: z.enum(['user', 'assistant']),
  content: z.string(),
  attached_garment_ids: z.array(z.string()).optional(),
  attached_garments: z.array(GarmentSchema).optional(),
  referenced_garment_ids: z.array(z.string()).optional(),
  referenced_garments: z.array(GarmentSchema).optional(),
  linked_products: z.array(ChatLinkedProductSchema).optional(),
  suggested_outfit: ChatSuggestedOutfitSchema.nullable().optional(),
  avatar_state: z.enum(AVATAR_STATES).nullable().optional(),
  model: z.string().nullable().optional(),
  ai_trace: AiRequestTraceSchema.nullable().optional(),
  created_at: z.string(),
});
export type ChatMessage = z.infer<typeof ChatMessageSchema>;

export type ChatProgressStage =
  | 'saving'
  | 'links'
  | 'weather'
  | 'images'
  | 'llm'
  | 'retry'
  | 'fallback';

export interface ChatProgressEvent {
  stage: ChatProgressStage;
  message: string;
  detail?: string;
  elapsed_ms: number;
}

export interface ChatReplyMeta {
  elapsed_ms: number;
  provider: string;
  model: string;
  image_count: number;
  fell_back_to_text: boolean;
  inventory_count: number;
  linked_product_count?: number;
  ai_trace?: AiRequestTrace;
}

export interface ChatStreamDonePayload {
  session: ChatSession | null;
  user_message: ChatMessage;
  assistant_message: ChatMessage;
  meta: ChatReplyMeta;
}

export interface ChatStreamErrorPayload {
  error: string;
  status: number;
  stage: string;
  elapsed_ms: number;
  provider?: string;
  model?: string;
  used_images?: boolean;
  user_message?: ChatMessage;
}

export const AuthStatusSchema = z.object({
  auth_mode: z.enum(['none', 'password']),
  authenticated: z.boolean(),
});
export type AuthStatus = z.infer<typeof AuthStatusSchema>;

export const WARDROBE_BACKUP_FORMAT = 'tansu-wardrobe-backup' as const;
export const WARDROBE_BACKUP_VERSION = 2 as const;
export const IMPORT_MODES = ['merge', 'replace'] as const;
export type WardrobeImportMode = (typeof IMPORT_MODES)[number];

export const BackupGarmentSchema = z.object({
  id: z.string().trim().min(1).max(120).optional(),
  name: z.string().trim().min(1).max(120),
  brand: OptionalBrandSchema,
  category: GarmentCategorySchema,
  silhouette: z.enum(GARMENT_SILHOUETTES).default('relaxed'),
  fabric: z.string().trim().min(1).max(120),
  warmth: z.enum(GARMENT_WARMTHS).default('mid'),
  weather_sensitive: z.boolean().default(false),
  colors: z.array(z.string().trim().max(40)).max(20).default([]),
  size: OptionalSizeSchema,
  store_url: OptionalStoreUrlSchema,
  purchase_date: OptionalPurchaseDateSchema,
  purchase_price: OptionalPurchasePriceSchema,
  condition: OptionalConditionSchema,
  care_status: z.enum(GARMENT_CARE_STATUSES).optional(),
  laundry_status: z.enum(['clean', 'needs_wash']).nullable().optional(),
  notes: z.string().trim().max(500).nullable().optional(),
  description: z.string().trim().max(800).nullable().optional(),
  archived: z.boolean().default(false),
  created_at: z.string().optional(),
  updated_at: z.string().optional(),
  image: BackupImageSchema.nullable().optional(),
  photos: z.array(BackupImageSchema).max(MAX_GARMENT_PHOTOS).optional(),
  photo_files: z
    .array(z.string().min(1).max(300))
    .max(MAX_GARMENT_PHOTOS)
    .optional(),
});
export type BackupGarment = z.infer<typeof BackupGarmentSchema>;

export const WardrobeBackupSchema = z.object({
  format: z.literal(WARDROBE_BACKUP_FORMAT),
  version: z.union([z.literal(1), z.literal(2)]),
  exported_at: z.string(),
  includes_photos: z.boolean().default(true),
  garments: z.array(BackupGarmentSchema).max(2000),
  outfit_logs: z.array(z.unknown()).optional(),
});
export type WardrobeBackup = z.infer<typeof WardrobeBackupSchema>;

export const WardrobeImportRequestSchema = z.object({
  mode: z.enum(IMPORT_MODES).default('merge'),
  backup: z.union([
    WardrobeBackupSchema,
    z.array(BackupGarmentSchema).max(2000),
  ]),
});
export type WardrobeImportRequest = z.infer<typeof WardrobeImportRequestSchema>;

export const WardrobeImportResultSchema = z.object({
  mode: z.enum(IMPORT_MODES),
  imported_garments: z.number().int().nonnegative(),
  skipped_garments: z.number().int().nonnegative(),
  restored_photos: z.number().int().nonnegative(),
  failed_photos: z.number().int().nonnegative(),
  total_garments: z.number().int().nonnegative(),
});
export type WardrobeImportResult = z.infer<typeof WardrobeImportResultSchema>;

export const ScrapedImageAssetSchema = z.object({
  url: z.string().min(1).max(2000),
  mime: z.string().min(1).max(64),
  data: z.string().min(1),
  alt: z.string().nullable().optional(),
});
export type ScrapedImageAsset = z.infer<typeof ScrapedImageAssetSchema>;

export const ImportGarmentFromUrlRequestSchema = z
  .object({
    url: HttpUrlString.optional(),
    color: z.string().trim().max(80).optional(),
    size: z.string().trim().max(40).optional(),
    raw_text: z.string().trim().max(15000).optional(),
    skip_images: z.boolean().optional(),
    llm_mode: LlmModelModeSchema.optional(),
  })
  .refine(
    (data) => Boolean(data.url?.trim() || data.raw_text?.trim()),
    { message: 'Provide a product URL or pasted product text' }
  );
export type ImportGarmentFromUrlRequest = z.infer<
  typeof ImportGarmentFromUrlRequestSchema
>;

export const ImportGarmentDraftSchema = z.object({
  name: z.string(),
  brand: z.string().nullable(),
  category: GarmentCategorySchema,
  silhouette: z.enum(GARMENT_SILHOUETTES),
  fabric: z.string(),
  warmth: z.enum(GARMENT_WARMTHS),
  weather_sensitive: z.boolean(),
  colors: z.array(z.string()),
  size: z.string().nullable(),
  description: z.string(),
  notes: z.string().nullable(),
  store_url: z.string().nullable(),
  purchase_price: z.number().nullable(),
});
export type ImportGarmentDraft = z.infer<typeof ImportGarmentDraftSchema>;

export const ImportGarmentFromUrlResponseSchema = z.object({
  draft: ImportGarmentDraftSchema,
  image: ScrapedImageAssetSchema.nullable(),
  candidate_images: z.array(ScrapedImageAssetSchema),
  selected_image_url: z.string().nullable(),
  source: z.enum(['llm', 'local_fallback']),
  model: z.string().optional(),
  warnings: z.array(z.string()),
  ai_trace: AiRequestTraceSchema.nullable().optional(),
});
export type ImportGarmentFromUrlResponse = z.infer<
  typeof ImportGarmentFromUrlResponseSchema
>;

export const FetchRemoteImageRequestSchema = z.object({
  url: z
    .string()
    .trim()
    .min(1)
    .max(2000)
    .refine((val) => /^https?:\/\//i.test(val), 'Must be an http(s) URL'),
  referer: HttpUrlString.optional(),
});
export type FetchRemoteImageRequest = z.infer<
  typeof FetchRemoteImageRequestSchema
>;

export const DraftGarmentDescriptionRequestSchema = z.object({
  garment_id: z.string().trim().max(120).optional(),
  name: z.string().trim().max(120).optional(),
  brand: z.string().trim().max(80).nullable().optional(),
  category: GarmentCategorySchema.optional(),
  silhouette: z.enum(GARMENT_SILHOUETTES).optional(),
  fabric: z.string().trim().max(120).optional(),
  warmth: z.enum(GARMENT_WARMTHS).optional(),
  weather_sensitive: z.boolean().optional(),
  colors: z.array(z.string().trim().max(40)).max(8).optional(),
  size: z.string().trim().max(40).nullable().optional(),
  notes: z.string().trim().max(500).nullable().optional(),
  store_url: HttpUrlString.nullable().optional(),
  image: BackupImageSchema.nullable().optional(),
  images: z.array(BackupImageSchema).max(3).optional(),
  llm_mode: LlmModelModeSchema.optional(),
});
export type DraftGarmentDescriptionRequest = z.infer<
  typeof DraftGarmentDescriptionRequestSchema
>;

export const DraftGarmentDescriptionResponseSchema = z.object({
  description: z.string(),
  source: z.enum(['llm', 'local_fallback']),
  used_image: z.boolean(),
  model: z.string().optional(),
  ai_trace: AiRequestTraceSchema.nullable().optional(),
});
export type DraftGarmentDescriptionResponse = z.infer<
  typeof DraftGarmentDescriptionResponseSchema
>;

export const GARMENT_SORT_OPTIONS = [
  'created_desc',
  'purchase_date_desc',
  'purchase_date_asc',
  'price_desc',
  'price_asc',
] as const;
export type GarmentSortOption = (typeof GARMENT_SORT_OPTIONS)[number];

export function sortGarments<
  T extends Pick<Garment, 'created_at' | 'purchase_date' | 'purchase_price'>,
>(garments: readonly T[], sortBy: GarmentSortOption): T[] {
  const copy = [...garments];
  const byCreatedDesc = (a: T, b: T) =>
    b.created_at.localeCompare(a.created_at);

  copy.sort((a, b) => {
    switch (sortBy) {
      case 'created_desc':
        return byCreatedDesc(a, b);

      case 'purchase_date_desc':
      case 'purchase_date_asc': {
        const aDate = a.purchase_date;
        const bDate = b.purchase_date;
        if (aDate === null && bDate === null) return byCreatedDesc(a, b);
        if (aDate === null) return 1;
        if (bDate === null) return -1;
        const cmp =
          sortBy === 'purchase_date_desc'
            ? bDate.localeCompare(aDate)
            : aDate.localeCompare(bDate);
        return cmp !== 0 ? cmp : byCreatedDesc(a, b);
      }

      case 'price_desc':
      case 'price_asc': {
        const aPrice = a.purchase_price;
        const bPrice = b.purchase_price;
        if (aPrice === null && bPrice === null) return byCreatedDesc(a, b);
        if (aPrice === null) return 1;
        if (bPrice === null) return -1;
        const diff =
          sortBy === 'price_desc' ? bPrice - aPrice : aPrice - bPrice;
        return Math.abs(diff) > 1e-9 ? diff : byCreatedDesc(a, b);
      }
    }
  });

  return copy;
}

export const BulkGarmentPatchSchema = z
  .object({
    // Primary fields
    condition: OptionalConditionSchema,
    care_status: z.enum(GARMENT_CARE_STATUSES).optional(),
    // Extra fields
    category: GarmentCategorySchema.optional(),
    silhouette: z.enum(GARMENT_SILHOUETTES).optional(),
    warmth: z.enum(GARMENT_WARMTHS).optional(),
    weather_sensitive: z.boolean().optional(),
    brand: OptionalBrandSchema,
    size: OptionalSizeSchema,
  })
  .strict()
  .refine((p) => Object.values(p).some((v) => v !== undefined), {
    message: 'Bulk patch must include at least one field to update',
  });
export type BulkGarmentPatch = z.infer<typeof BulkGarmentPatchSchema>;

export const BulkGarmentPerItemUpdateSchema = z.object({
  id: z.string().trim().min(1).max(120),
  patch: BulkGarmentPatchSchema,
});
export type BulkGarmentPerItemUpdate = z.infer<
  typeof BulkGarmentPerItemUpdateSchema
>;

export const BulkUpdateGarmentsRequestSchema = z.union([
  z.object({
    ids: z.array(z.string().trim().min(1).max(120)).min(1).max(500),
    patch: BulkGarmentPatchSchema,
  }),
  z.object({
    updates: z.array(BulkGarmentPerItemUpdateSchema).min(1).max(500),
  }),
]);
export type BulkUpdateGarmentsRequest = z.infer<
  typeof BulkUpdateGarmentsRequestSchema
>;

export interface BulkUpdateGarmentsResponse {
  updated_count: number;
  garments: Garment[];
  undo_updates: BulkGarmentPerItemUpdate[];
}

export const BulkDeleteGarmentsRequestSchema = z.object({
  ids: z.array(z.string().trim().min(1).max(120)).min(1).max(500),
});
export type BulkDeleteGarmentsRequest = z.infer<
  typeof BulkDeleteGarmentsRequestSchema
>;

export interface BulkDeleteGarmentsResponse {
  deleted_count: number;
  deleted_ids: string[];
}

export type ContextualChatGarmentInput = Pick<
  Garment,
  'id' | 'name' | 'category' | 'warmth' | 'weather_sensitive' | 'care_status'
>;

export function buildContextualChatPrompts(
  attachedGarments: readonly ContextualChatGarmentInput[],
  outfitContext?: Pick<ChatOutfitContext, 'date_key' | 'rain_exposure'> | null
): string[] {
  if (outfitContext) {
    const rainOrLayerPrompt =
      outfitContext.rain_exposure === 'heavy' ||
      outfitContext.rain_exposure === 'light'
        ? 'How does this handle rain or wind?'
        : 'Any layering tips for indoor vs outdoor temps?';

    return [
      'Is this warm enough for the forecast?',
      'Can I swap any specific item here?',
      rainOrLayerPrompt,
      'Why did you pick this combination?',
    ];
  }

  if (attachedGarments.length === 0) {
    return [
      'What’s in laundry or needs refreshing?',
      'Build an outfit for today’s weather',
      'Which shoes work if it rains later?',
      'What gaps should I fill in my wardrobe?',
    ];
  }

  if (attachedGarments.length === 1) {
    const g = attachedGarments[0]!;
    const cat = normalizeGarmentCategory(g.category);

    const pairingPrompt =
      cat === 'footwear'
        ? 'Build 2 outfits around these shoes'
        : cat === 'jackets' || cat === 'coats'
        ? 'What should I layer underneath this?'
        : cat === 'pants-shorts'
        ? 'What tops and shoes pair best with this?'
        : cat === 'suits'
        ? 'How can I dress this up or down?'
        : cat === 'accessories'
        ? 'Which outfits in my closet suit this best?'
        : 'Build 2 outfits around this for today’s weather';

    const weatherOrShoePrompt = g.weather_sensitive
      ? 'How should I style and protect this in wet weather?'
      : cat === 'footwear'
      ? 'How does this hold up for today’s weather?'
      : 'What shoes work best with this?';

    const careOrOccasionPrompt =
      g.care_status === 'in_laundry'
        ? 'How should I wash and care for this fabric?'
        : g.care_status === 'needs_refresh'
        ? 'How should I refresh or steam this fabric?'
        : 'What occasions and seasons does this fit best?';

    return [
      'What else should I wear with this?',
      pairingPrompt,
      weatherOrShoePrompt,
      careOrOccasionPrompt,
    ];
  }

  const normalizedCategories = attachedGarments.map((g) =>
    normalizeGarmentCategory(g.category)
  );

  const hasFootwear = normalizedCategories.includes('footwear');
  const hasOuterwear = normalizedCategories.some(
    (c) => c === 'jackets' || c === 'coats'
  );
  const hasBottom = normalizedCategories.some(
    (c) => c === 'pants-shorts' || c === 'suits'
  );
  const hasTop = normalizedCategories.some(
    (c) =>
      c === 't-shirts' ||
      c === 'casual-shirts' ||
      c === 'dress-shirts' ||
      c === 'sweaters' ||
      c === 'suits'
  );

  const missingSlotPrompt = !hasFootwear
    ? 'What shoes should I wear with these?'
    : !hasOuterwear
    ? 'What jacket or layer finishes this?'
    : !hasBottom
    ? 'What pants or shorts pair best with these?'
    : !hasTop
    ? 'What top works best with these?'
    : 'Any swaps or accessories to elevate this?';

  const sameCategoryPair =
    attachedGarments.length === 2 &&
    normalizedCategories[0] === normalizedCategories[1];

  const comboPrompt = sameCategoryPair
    ? 'Which of these two works better for today?'
    : !hasFootwear || !hasBottom || !hasTop
    ? 'Complete this outfit from my closet'
    : 'Rate the proportions, colors, and fabrics here';

  return [
    'Do these work well together?',
    missingSlotPrompt,
    comboPrompt,
    'Does this combination suit today’s weather?',
  ];
}
