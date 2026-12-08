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

export const LAUNDRY_STATUSES = ['clean', 'needs_wash'] as const;
export type LaundryStatus = (typeof LAUNDRY_STATUSES)[number];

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
  outfit_logged: z.string(),
  error: z.string(),
  laundry_alert: z.string(),
  overworn_alert: z.string(),
  dust_collector: z.string(),
  call_in_greeting: z.string(),
  packing_intro: z.string(),
  purchase_intro: z.string(),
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
  wear_count: z.number().int().nonnegative(),
  wears_since_wash: z.number().int().nonnegative().nullable(),
  max_wears_before_wash: z.number().int().positive(),
  laundry_status: z.enum(LAUNDRY_STATUSES).nullable(),
  last_worn_at: z.string().nullable(),
  last_washed_at: z.string().nullable(),
  notes: z.string().nullable(),
  description: z.string().nullable(),
  archived: z.boolean(),
  created_at: z.string(),
  updated_at: z.string(),
  // Rotation computed flags (populated on read)
  recent_wears: z.number().int().nonnegative().optional(),
  is_overworn: z.boolean().optional(),
  is_dust_collector: z.boolean().optional(),
  days_since_worn: z.number().int().nonnegative().nullable().optional(),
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
  wear_count: z.number().int().min(0).max(100000).optional(),
  wears_since_wash: z.number().int().min(0).max(10000).nullable().optional(),
  max_wears_before_wash: z.number().int().min(1).max(60).default(3),
  laundry_status: z.enum(LAUNDRY_STATUSES).nullable().default(null),
  notes: z.string().trim().max(500).nullable().optional(),
  description: z.string().trim().max(800).nullable().optional(),
});
export type CreateGarmentInput = z.infer<typeof CreateGarmentSchema>;

export const UpdateGarmentSchema = CreateGarmentSchema.partial().extend({
  wear_count: z.number().int().min(0).max(100000).optional(),
  wears_since_wash: z.number().int().min(0).max(10000).nullable().optional(),
  last_worn_at: z.string().nullable().optional(),
  last_washed_at: z.string().nullable().optional(),
  archived: z.boolean().optional(),
});
export type UpdateGarmentInput = z.infer<typeof UpdateGarmentSchema>;

export const WeatherDailyForecastSchema = z.object({
  date: z.string(),
  temp_max: z.number(),
  temp_min: z.number(),
  precipitation_prob: z.number(),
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
  temperature: z.number(),
  apparent_temperature: z.number(),
  temp_min: z.number(),
  temp_max: z.number(),
  precipitation_mm: z.number(),
  precipitation_prob: z.number(),
  wind_speed: z.number(),
  weather_code: z.number(),
  condition: z.string(),
  is_rainy: z.boolean(),
  is_cold: z.boolean(),
  is_hot: z.boolean(),
  is_windy: z.boolean(),
  fetched_at: z.string(),
  daily: z.array(WeatherDailyForecastSchema).optional(),
});
export type WeatherSnapshot = z.infer<typeof WeatherSnapshotSchema>;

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
  includes_dust_collector: z.boolean().optional(),
});
export type OutfitRecommendation = z.infer<typeof OutfitRecommendationSchema>;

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
  clean_count: z.number().int().nonnegative().optional(),
  total_count: z.number().int().nonnegative().optional(),
  cached_occasions: z.array(z.string()).optional(),
});
export type DailyPullResponse = z.infer<typeof DailyPullResponseSchema>;

export const OutfitLogSchema = z.object({
  id: z.string(),
  worn_at: z.string(),
  valet_id: z.string(),
  occasion: z.string(),
  briefing: z.string().nullable(),
  weather_snapshot: WeatherSnapshotSchema.nullable(),
  garments: z.array(GarmentSchema),
  created_at: z.string(),
});
export type OutfitLog = z.infer<typeof OutfitLogSchema>;

export const CareSummarySchema = z.object({
  needs_wash: z.array(GarmentSchema),
  overworn: z.array(GarmentSchema),
  dust_collectors: z.array(GarmentSchema),
  clean_count: z.number().int().nonnegative(),
  total_count: z.number().int().nonnegative(),
  recent_logs: z.array(OutfitLogSchema),
});
export type CareSummary = z.infer<typeof CareSummarySchema>;

export const AppSettingsSchema = z.object({
  primary_valet_id: z.string().nullable(),
  location_name: z.string(),
  latitude: z.number(),
  longitude: z.number(),
  temp_unit: z.enum(TEMP_UNITS),
  currency: z.enum(CURRENCY_CODES).default('EUR'),
  overworn_days_window: z.number().int().min(1).max(30),
  overworn_threshold: z.number().int().min(1).max(14),
  dust_collector_days: z.number().int().min(7).max(365),
  onboarding_completed: z.boolean(),
  custom_occasions: z.array(z.string().trim().min(1).max(120)).max(12).default([]),
  custom_categories: z.array(CustomCategorySchema).max(24).default([]),
  hidden_categories: z.array(z.string().trim().min(1).max(60)).max(24).default([]),
  llm_configured: z.boolean().optional(),
  llm_provider: z.string().optional(),
  llm_model: z.string().optional(),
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
  overworn_days_window: z.number().int().min(1).max(30).optional(),
  overworn_threshold: z.number().int().min(1).max(14).optional(),
  dust_collector_days: z.number().int().min(7).max(365).optional(),
  onboarding_completed: z.boolean().optional(),
  custom_occasions: z.array(z.string().trim().min(1).max(120)).max(12).optional(),
  custom_categories: z.array(CustomCategorySchema).max(24).optional(),
  hidden_categories: z.array(z.string().trim().min(1).max(60)).max(24).optional(),
});
export type UpdateSettingsInput = z.infer<typeof UpdateSettingsSchema>;

export const PackingRequestSchema = z.object({
  valet_id: z.string().optional(),
  destination: z.string().trim().min(1).max(120),
  latitude: z.number().optional(),
  longitude: z.number().optional(),
  days: z.number().int().min(1).max(21),
  occasion: z.string().trim().min(1).max(120).default('General travel'),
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
});
export type PackingResponse = z.infer<typeof PackingResponseSchema>;

export const PurchaseCheckRequestSchema = z.object({
  valet_id: z.string().optional(),
  name: z.string().trim().min(1).max(120),
  category: GarmentCategorySchema,
  silhouette: z.enum(GARMENT_SILHOUETTES).optional(),
  fabric: z.string().trim().max(120).optional(),
  color: z.string().trim().max(60).optional(),
  notes: z.string().trim().max(400).optional(),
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
});
export type PurchaseCheckResponse = z.infer<typeof PurchaseCheckResponseSchema>;

export const MAX_CHAT_ATTACHED_GARMENTS = 12;
export const MAX_CHAT_VISION_IMAGES = 6;

export const ChatSuggestedOutfitSchema = z.object({
  title: z.string().trim().min(1).max(120),
  occasion: z.string().trim().min(1).max(120).default('Everyday'),
  garment_ids: z.array(z.string().trim().min(1)).min(2),
  garments: z.array(GarmentSchema).optional(),
  briefing: z.string().trim().max(600).optional(),
});
export type ChatSuggestedOutfit = z.infer<typeof ChatSuggestedOutfitSchema>;

export const ChatSessionSchema = z.object({
  id: z.string(),
  valet_id: z.string(),
  mode: z.enum(CHAT_MODES),
  title: z.string(),
  metadata: z.record(z.unknown()).nullable(),
  focus_garment_ids: z.array(z.string()).optional(),
  focus_garments: z.array(GarmentSchema).optional(),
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
  focus_garment_ids: z
    .array(z.string().trim().min(1).max(120))
    .max(MAX_CHAT_ATTACHED_GARMENTS)
    .optional(),
});
export type CreateChatSessionRequest = z.infer<
  typeof CreateChatSessionRequestSchema
>;

export const UpdateChatSessionSchema = z
  .object({
    title: z.string().trim().min(1).max(120).optional(),
    focus_garment_ids: z
      .array(z.string().trim().min(1).max(120))
      .max(MAX_CHAT_ATTACHED_GARMENTS)
      .optional(),
  })
  .refine(
    (data) =>
      data.title !== undefined || data.focus_garment_ids !== undefined,
    {
      message: 'Provide a title or focus_garment_ids to update',
    }
  );
export type UpdateChatSessionInput = z.infer<typeof UpdateChatSessionSchema>;

export const SendChatMessageRequestSchema = z.object({
  content: z.string().trim().min(1).max(2000),
  valet_id: z.string().optional(),
  attached_garment_ids: z
    .array(z.string().trim().min(1).max(120))
    .max(MAX_CHAT_ATTACHED_GARMENTS)
    .optional(),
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
  suggested_outfit: ChatSuggestedOutfitSchema.nullable().optional(),
  avatar_state: z.enum(AVATAR_STATES).nullable().optional(),
  created_at: z.string(),
});
export type ChatMessage = z.infer<typeof ChatMessageSchema>;

export type ChatProgressStage =
  | 'saving'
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
export const WARDROBE_BACKUP_VERSION = 1 as const;
export const IMPORT_MODES = ['merge', 'replace'] as const;
export type WardrobeImportMode = (typeof IMPORT_MODES)[number];

export const BackupImageSchema = z.object({
  mime: z.string().min(1).max(64),
  data: z.string().min(1),
});
export type BackupImage = z.infer<typeof BackupImageSchema>;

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
  wear_count: z.number().int().min(0).default(0),
  wears_since_wash: z.number().int().min(0).nullable().default(null),
  max_wears_before_wash: z.number().int().min(1).max(60).default(3),
  laundry_status: z.enum(LAUNDRY_STATUSES).nullable().default(null),
  last_worn_at: z.string().nullable().optional(),
  last_washed_at: z.string().nullable().optional(),
  notes: z.string().trim().max(500).nullable().optional(),
  description: z.string().trim().max(800).nullable().optional(),
  archived: z.boolean().default(false),
  created_at: z.string().optional(),
  updated_at: z.string().optional(),
  image: BackupImageSchema.nullable().optional(),
});
export type BackupGarment = z.infer<typeof BackupGarmentSchema>;

export const BackupOutfitLogSchema = z.object({
  id: z.string().trim().min(1).max(120).optional(),
  worn_at: z.string().min(1),
  valet_id: z.string().trim().min(1).max(120),
  occasion: z.string().trim().min(1).max(120).default('Everyday'),
  briefing: z.string().nullable().optional(),
  weather_snapshot: WeatherSnapshotSchema.nullable().optional(),
  garment_ids: z.array(z.string().min(1)).default([]),
  created_at: z.string().optional(),
});
export type BackupOutfitLog = z.infer<typeof BackupOutfitLogSchema>;

export const WardrobeBackupSchema = z.object({
  format: z.literal(WARDROBE_BACKUP_FORMAT),
  version: z.literal(WARDROBE_BACKUP_VERSION),
  exported_at: z.string(),
  includes_photos: z.boolean().default(true),
  garments: z.array(BackupGarmentSchema).max(2000),
  outfit_logs: z.array(BackupOutfitLogSchema).max(10000).default([]),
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
  imported_outfit_logs: z.number().int().nonnegative(),
  skipped_outfit_logs: z.number().int().nonnegative(),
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
  max_wears_before_wash: z.number().int().min(1).max(60),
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
  warnings: z.array(z.string()),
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
});
export type DraftGarmentDescriptionRequest = z.infer<
  typeof DraftGarmentDescriptionRequestSchema
>;

export const DraftGarmentDescriptionResponseSchema = z.object({
  description: z.string(),
  source: z.enum(['llm', 'local_fallback']),
  used_image: z.boolean(),
});
export type DraftGarmentDescriptionResponse = z.infer<
  typeof DraftGarmentDescriptionResponseSchema
>;

export const GARMENT_SORT_OPTIONS = [
  'created_desc',
  'purchase_date_desc',
  'purchase_date_asc',
  'wears_desc',
  'wears_asc',
  'cpw_desc',
  'cpw_asc',
] as const;
export type GarmentSortOption = (typeof GARMENT_SORT_OPTIONS)[number];

export function computeCostPerWear(
  purchasePrice: number | null | undefined,
  wearCount: number
): number | null {
  if (purchasePrice === null || purchasePrice === undefined || wearCount <= 0) {
    return null;
  }
  return Math.round((purchasePrice / wearCount) * 100) / 100;
}

export function sortGarments<
  T extends Pick<
    Garment,
    'created_at' | 'purchase_date' | 'purchase_price' | 'wear_count'
  >,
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

      case 'wears_desc': {
        const diff = b.wear_count - a.wear_count;
        return diff !== 0 ? diff : byCreatedDesc(a, b);
      }

      case 'wears_asc': {
        const diff = a.wear_count - b.wear_count;
        return diff !== 0 ? diff : byCreatedDesc(a, b);
      }

      case 'cpw_desc': {
        const aPrice = a.purchase_price;
        const bPrice = b.purchase_price;
        if (aPrice === null && bPrice === null) return byCreatedDesc(a, b);
        if (aPrice === null) return 1;
        if (bPrice === null) return -1;
        const aEff = aPrice / Math.max(1, a.wear_count);
        const bEff = bPrice / Math.max(1, b.wear_count);
        const diff = bEff - aEff;
        if (Math.abs(diff) > 1e-9) return diff;
        const aZero = a.wear_count === 0;
        const bZero = b.wear_count === 0;
        if (aZero !== bZero) return aZero ? -1 : 1;
        return byCreatedDesc(a, b);
      }

      case 'cpw_asc': {
        const aPrice = a.purchase_price;
        const bPrice = b.purchase_price;
        if (aPrice === null && bPrice === null) return byCreatedDesc(a, b);
        if (aPrice === null) return 1;
        if (bPrice === null) return -1;
        const aWorn = a.wear_count >= 1;
        const bWorn = b.wear_count >= 1;
        if (aWorn !== bWorn) return aWorn ? -1 : 1;
        const aVal = aWorn ? aPrice / a.wear_count : aPrice;
        const bVal = bWorn ? bPrice / b.wear_count : bPrice;
        const diff = aVal - bVal;
        if (Math.abs(diff) > 1e-9) return diff;
        return byCreatedDesc(a, b);
      }
    }
  });

  return copy;
}

export const BulkGarmentPatchSchema = z
  .object({
    // Primary fields
    condition: OptionalConditionSchema,
    laundry_status: z.enum(LAUNDRY_STATUSES).nullable().optional(),
    wears_since_wash: z.number().int().min(0).max(10000).nullable().optional(),
    max_wears_before_wash: z.number().int().min(1).max(60).optional(),
    wear_count: z.number().int().min(0).max(100000).optional(),
    wear_count_delta: z.number().int().min(-10000).max(10000).optional(),
    // Extra fields (for "More fields" and future expansion)
    category: GarmentCategorySchema.optional(),
    silhouette: z.enum(GARMENT_SILHOUETTES).optional(),
    warmth: z.enum(GARMENT_WARMTHS).optional(),
    weather_sensitive: z.boolean().optional(),
    brand: OptionalBrandSchema,
    size: OptionalSizeSchema,
    // Restore/timestamp fields (for lossless Undo)
    last_worn_at: z.string().nullable().optional(),
    last_washed_at: z.string().nullable().optional(),
  })
  .strict()
  .refine(
    (p) => !(p.wear_count !== undefined && p.wear_count_delta !== undefined),
    {
      message: 'Cannot specify both wear_count and wear_count_delta',
    }
  )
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
  'id' | 'name' | 'category' | 'warmth' | 'weather_sensitive' | 'laundry_status'
>;

export function buildContextualChatPrompts(
  attachedGarments: readonly ContextualChatGarmentInput[]
): string[] {
  if (attachedGarments.length === 0) {
    return [
      'What needs washing right now?',
      'Style my unworn pieces for tonight',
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
      g.laundry_status === 'needs_wash'
        ? 'How should I wash and care for this fabric?'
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
