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
  category: GarmentCategorySchema,
  silhouette: z.enum(GARMENT_SILHOUETTES),
  fabric: z.string(),
  warmth: z.enum(GARMENT_WARMTHS),
  weather_sensitive: z.boolean(),
  colors: z.array(z.string()),
  size: z.string().nullable(),
  store_url: z.string().nullable(),
  image_path: z.string().nullable(),
  thumb_path: z.string().nullable(),
  wear_count: z.number().int().nonnegative(),
  wears_since_wash: z.number().int().nonnegative(),
  max_wears_before_wash: z.number().int().positive(),
  laundry_status: z.enum(LAUNDRY_STATUSES),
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
  category: GarmentCategorySchema,
  silhouette: z.enum(GARMENT_SILHOUETTES).default('relaxed'),
  fabric: z.string().trim().min(1).max(120),
  warmth: z.enum(GARMENT_WARMTHS).default('mid'),
  weather_sensitive: z.boolean().default(false),
  colors: z.array(z.string().trim().min(1).max(40)).max(8).default([]),
  size: OptionalSizeSchema,
  store_url: OptionalStoreUrlSchema,
  max_wears_before_wash: z.number().int().min(1).max(60).default(3),
  laundry_status: z.enum(LAUNDRY_STATUSES).default('clean'),
  notes: z.string().trim().max(500).nullable().optional(),
  description: z.string().trim().max(800).nullable().optional(),
});
export type CreateGarmentInput = z.infer<typeof CreateGarmentSchema>;

export const UpdateGarmentSchema = CreateGarmentSchema.partial().extend({
  wear_count: z.number().int().min(0).optional(),
  wears_since_wash: z.number().int().min(0).optional(),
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

export const ChatSessionSchema = z.object({
  id: z.string(),
  valet_id: z.string(),
  mode: z.enum(CHAT_MODES),
  title: z.string(),
  metadata: z.record(z.unknown()).nullable(),
  created_at: z.string(),
  updated_at: z.string(),
  message_count: z.number().int().nonnegative().optional(),
  last_message_preview: z.string().nullable().optional(),
});
export type ChatSession = z.infer<typeof ChatSessionSchema>;

export const UpdateChatSessionSchema = z.object({
  title: z.string().trim().min(1).max(120),
});
export type UpdateChatSessionInput = z.infer<typeof UpdateChatSessionSchema>;

export const ChatMessageSchema = z.object({
  id: z.string(),
  session_id: z.string(),
  role: z.enum(['user', 'assistant']),
  content: z.string(),
  referenced_garment_ids: z.array(z.string()).optional(),
  referenced_garments: z.array(GarmentSchema).optional(),
  avatar_state: z.enum(AVATAR_STATES).nullable().optional(),
  created_at: z.string(),
});
export type ChatMessage = z.infer<typeof ChatMessageSchema>;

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
  category: GarmentCategorySchema,
  silhouette: z.enum(GARMENT_SILHOUETTES).default('relaxed'),
  fabric: z.string().trim().min(1).max(120),
  warmth: z.enum(GARMENT_WARMTHS).default('mid'),
  weather_sensitive: z.boolean().default(false),
  colors: z.array(z.string().trim().max(40)).max(20).default([]),
  size: OptionalSizeSchema,
  store_url: OptionalStoreUrlSchema,
  wear_count: z.number().int().min(0).default(0),
  wears_since_wash: z.number().int().min(0).default(0),
  max_wears_before_wash: z.number().int().min(1).max(60).default(3),
  laundry_status: z.enum(LAUNDRY_STATUSES).default('clean'),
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
