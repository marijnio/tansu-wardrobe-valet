import React, { useMemo, useState } from 'react';
import { CloudRain, Clock, Droplets, Thermometer } from 'lucide-react';
import {
  DAY_WINDOWS,
  DAY_WINDOW_RANGES,
  summarizeWeatherWindow,
  type DayWindow,
  type WeatherHourlyPoint,
  type WeatherSnapshot,
} from '@tansu/shared';

interface WeatherForecastChartProps {
  weather: WeatherSnapshot;
  dayWindow: DayWindow;
  onDayWindowChange: (next: DayWindow) => void;
  title?: string;
  isToday?: boolean;
}

const VIEW_W = 640;
const VIEW_H = 160;
const PAD_LEFT = 36;
const PAD_RIGHT = 38;
const PAD_TOP = 18;
const PAD_BOTTOM = 26;
const PLOT_W = VIEW_W - PAD_LEFT - PAD_RIGHT;
const PLOT_H = VIEW_H - PAD_TOP - PAD_BOTTOM;

function formatHourLabel(hour: number): string {
  return `${String(hour).padStart(2, '0')}:00`;
}

function buildSmoothPath(points: Array<{ x: number; y: number }>): string {
  if (points.length === 0) return '';
  if (points.length === 1) return `M ${points[0]!.x} ${points[0]!.y}`;
  let d = `M ${points[0]!.x.toFixed(1)} ${points[0]!.y.toFixed(1)}`;
  for (let i = 0; i < points.length - 1; i += 1) {
    const p0 = points[Math.max(0, i - 1)]!;
    const p1 = points[i]!;
    const p2 = points[i + 1]!;
    const p3 = points[Math.min(points.length - 1, i + 2)]!;
    const cp1x = p1.x + (p2.x - p0.x) / 6;
    const cp1y = p1.y + (p2.y - p0.y) / 6;
    const cp2x = p2.x - (p3.x - p1.x) / 6;
    const cp2y = p2.y - (p3.y - p1.y) / 6;
    d += ` C ${cp1x.toFixed(1)} ${cp1y.toFixed(1)}, ${cp2x.toFixed(1)} ${cp2y.toFixed(1)}, ${p2.x.toFixed(1)} ${p2.y.toFixed(1)}`;
  }
  return d;
}

export function WeatherForecastChart({
  weather,
  dayWindow,
  onDayWindowChange,
  title = 'Today’s forecast',
  isToday = true,
}: WeatherForecastChartProps) {
  const hourly = weather.hourly ?? [];
  const currentHour = new Date().getHours();
  const [hoveredHour, setHoveredHour] = useState<number | null>(null);

  const windowSummary = useMemo(
    () => summarizeWeatherWindow(weather, dayWindow),
    [weather, dayWindow]
  );

  const chartData = useMemo(() => {
    if (hourly.length === 0) return null;

    const temps = hourly.map((h) => h.temperature);
    const rawMin = Math.min(...temps);
    const rawMax = Math.max(...temps);
    const tempSpan = Math.max(4, rawMax - rawMin);
    const tempMin = Math.floor(rawMin - tempSpan * 0.18);
    const tempMax = Math.ceil(rawMax + tempSpan * 0.18);

    const peakMm = Math.max(...hourly.map((h) => h.precipitation_mm), 0);
    // Keep scale grounded at >= 2 mm/h so a tiny 0.1 mm drizzle looks small rather than alarming
    const rainMax = Math.max(2, Math.ceil(peakMm * 1.25));

    const xForIndex = (idx: number) =>
      hourly.length === 1
        ? PAD_LEFT + PLOT_W / 2
        : PAD_LEFT + (idx / (hourly.length - 1)) * PLOT_W;

    const yForTemp = (t: number) =>
      PAD_TOP + ((tempMax - t) / Math.max(1, tempMax - tempMin)) * PLOT_H;

    const hForRain = (mm: number) =>
      Math.min(PLOT_H * 0.85, (mm / rainMax) * (PLOT_H * 0.85));

    const points = hourly.map((pt, idx) => ({
      pt,
      x: xForIndex(idx),
      y: yForTemp(pt.temperature),
      barH: hForRain(pt.precipitation_mm),
    }));

    const linePath = buildSmoothPath(points);
    const areaPath =
      points.length >= 2
        ? `${linePath} L ${points[points.length - 1]!.x.toFixed(1)} ${(PAD_TOP + PLOT_H).toFixed(1)} L ${points[0]!.x.toFixed(1)} ${(PAD_TOP + PLOT_H).toFixed(1)} Z`
        : '';

    const tempMid = Math.round((tempMin + tempMax) / 2);

    return {
      points,
      linePath,
      areaPath,
      tempMin,
      tempMid,
      tempMax,
      rainMax,
      barWidth: Math.max(6, Math.min(16, PLOT_W / Math.max(1, hourly.length) - 5)),
    };
  }, [hourly]);

  if (!chartData || hourly.length === 0) {
    return null;
  }

  const range = DAY_WINDOW_RANGES[dayWindow];
  const isHourInWindow = (hour: number) =>
    dayWindow === 'all_day' || (hour >= range.startHour && hour <= range.endHour);

  const defaultHour = isToday
    ? currentHour
    : dayWindow === 'all_day'
    ? 12
    : Math.round((range.startHour + range.endHour) / 2);

  const activePoint: WeatherHourlyPoint =
    (hoveredHour !== null
      ? hourly.find((h) => h.hour === hoveredHour)
      : hourly.find((h) => h.hour === defaultHour)) ?? hourly[0]!;

  const activeEntry =
    chartData.points.find((p) => p.pt.hour === activePoint.hour) ??
    chartData.points[0]!;

  const nowEntry = isToday
    ? chartData.points.find((p) => p.pt.hour === currentHour)
    : undefined;

  // Highlight band coordinates for sub-day window
  const windowBand = useMemo(() => {
    if (dayWindow === 'all_day') return null;
    const inRange = chartData.points.filter((p) => isHourInWindow(p.pt.hour));
    if (inRange.length === 0) return null;
    const halfStep = PLOT_W / Math.max(1, hourly.length - 1) / 2;
    const x1 = Math.max(PAD_LEFT, inRange[0]!.x - halfStep);
    const x2 = Math.min(PAD_LEFT + PLOT_W, inRange[inRange.length - 1]!.x + halfStep);
    return { x: x1, width: Math.max(4, x2 - x1) };
  }, [chartData.points, dayWindow, hourly.length]);

  const xTicks = [0, 6, 12, 18, 23].filter((h) =>
    hourly.some((pt) => pt.hour === h)
  );

  return (
    <section className="tansu-card p-4 space-y-3">
      {/* Top bar: Window summary + Day Window selector */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
          <span className="font-semibold text-[var(--ink)] inline-flex items-center gap-1.5">
            <Clock size={13} className="text-muted" />
            {title}
          </span>
          <span className="text-muted tabular-nums">
            {range.label}: {windowSummary.tempMin}–{windowSummary.tempMax}°
            {weather.unit}
          </span>
          {windowSummary.hasRain ? (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-sky-50 border border-sky-200/80 text-sky-900 font-medium tabular-nums">
              <CloudRain size={11} />
              {windowSummary.totalMm > 0
                ? `${windowSummary.totalMm} mm total · up to ${windowSummary.maxProb}%`
                : `Up to ${windowSummary.maxProb}% chance`}
            </span>
          ) : (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[var(--surface)] text-muted font-medium">
              Dry in {range.label.toLowerCase()}
            </span>
          )}
        </div>

        {/* Time-of-day window pills */}
        <div
          className="inline-flex items-center gap-0.5 p-0.5 rounded-full bg-[var(--surface)] border border-[var(--border)] self-start sm:self-auto"
          role="group"
          aria-label="Time of day window"
        >
          {DAY_WINDOWS.map((win) => {
            const info = DAY_WINDOW_RANGES[win];
            const active = dayWindow === win;
            return (
              <button
                key={win}
                type="button"
                onClick={() => onDayWindowChange(win)}
                title={`${info.label} (${info.shortRange})`}
                className={`px-2.5 py-1 rounded-full text-[11px] font-medium cursor-pointer transition-colors border-0 ${
                  active
                    ? 'bg-[var(--ink)] text-white'
                    : 'bg-transparent text-muted hover:text-[var(--ink)]'
                }`}
              >
                {info.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* SVG Chart */}
      <div className="relative select-none">
        <svg
          viewBox={`0 0 ${VIEW_W} ${VIEW_H}`}
          className="w-full h-auto block overflow-visible"
          role="img"
          aria-label={`Hourly temperature and precipitation chart for ${weather.location_name}`}
          onMouseLeave={() => setHoveredHour(null)}
        >
          <defs>
            <linearGradient id="tansuTempFill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="var(--accent)" stopOpacity="0.16" />
              <stop offset="100%" stopColor="var(--accent)" stopOpacity="0.01" />
            </linearGradient>
          </defs>

          {/* Selected day window highlight band */}
          {windowBand && (
            <rect
              x={windowBand.x}
              y={PAD_TOP}
              width={windowBand.width}
              height={PLOT_H}
              rx={6}
              fill="var(--accent)"
              fillOpacity={0.07}
            />
          )}

          {/* Horizontal gridlines + temp & rain axis labels */}
          {[
            { y: PAD_TOP, temp: chartData.tempMax, rain: `${chartData.rainMax}mm` },
            {
              y: PAD_TOP + PLOT_H / 2,
              temp: chartData.tempMid,
              rain: `${Math.round((chartData.rainMax / 2) * 10) / 10}mm`,
            },
            { y: PAD_TOP + PLOT_H, temp: chartData.tempMin, rain: '0' },
          ].map((tick, i) => (
            <g key={i}>
              <line
                x1={PAD_LEFT}
                y1={tick.y}
                x2={PAD_LEFT + PLOT_W}
                y2={tick.y}
                stroke="currentColor"
                strokeOpacity={i === 2 ? 0.14 : 0.08}
                strokeDasharray={i === 2 ? undefined : '3 3'}
              />
              <text
                x={PAD_LEFT - 6}
                y={tick.y + 3}
                textAnchor="end"
                fontSize={9.5}
                fill="var(--ink-muted)"
                className="tabular-nums"
              >
                {tick.temp}°
              </text>
              <text
                x={PAD_LEFT + PLOT_W + 6}
                y={tick.y + 3}
                textAnchor="start"
                fontSize={9}
                fill="#0284C7"
                fillOpacity={0.75}
                className="tabular-nums"
              >
                {tick.rain}
              </text>
            </g>
          ))}

          {/* Precipitation bars (mm/h) */}
          {chartData.points.map(({ pt, x, barH }) => {
            const inWin = isHourInWindow(pt.hour);
            const hasMm = pt.precipitation_mm > 0;
            const hasProbOnly = !hasMm && pt.precipitation_prob >= 30;
            const height = hasMm ? Math.max(3, barH) : hasProbOnly ? 3 : 0;
            if (height <= 0) return null;
            return (
              <rect
                key={`rain-${pt.hour}`}
                x={x - chartData.barWidth / 2}
                y={PAD_TOP + PLOT_H - height}
                width={chartData.barWidth}
                height={height}
                rx={2.5}
                fill={hasMm ? '#0EA5E9' : '#7DD3FC'}
                fillOpacity={
                  inWin ? (hasMm ? 0.55 : 0.35) : hasMm ? 0.2 : 0.12
                }
              />
            );
          })}

          {/* Temperature area + smooth line */}
          {chartData.areaPath && (
            <path d={chartData.areaPath} fill="url(#tansuTempFill)" />
          )}
          {chartData.linePath && (
            <path
              d={chartData.linePath}
              fill="none"
              stroke="var(--accent)"
              strokeWidth={2}
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          )}

          {/* "Now" vertical marker */}
          {nowEntry && (
            <g>
              <line
                x1={nowEntry.x}
                y1={PAD_TOP}
                x2={nowEntry.x}
                y2={PAD_TOP + PLOT_H}
                stroke="var(--ink)"
                strokeOpacity={0.28}
                strokeDasharray="2 2"
              />
              <text
                x={nowEntry.x}
                y={PAD_TOP - 5}
                textAnchor="middle"
                fontSize={8.5}
                fontWeight={600}
                fill="var(--ink-muted)"
              >
                Now
              </text>
            </g>
          )}

          {/* Hovered / active hour indicator */}
          {activeEntry && (
            <g>
              {hoveredHour !== null && (
                <line
                  x1={activeEntry.x}
                  y1={PAD_TOP}
                  x2={activeEntry.x}
                  y2={PAD_TOP + PLOT_H}
                  stroke="var(--accent)"
                  strokeOpacity={0.35}
                />
              )}
              <circle
                cx={activeEntry.x}
                cy={activeEntry.y}
                r={4}
                fill="var(--card)"
                stroke="var(--accent)"
                strokeWidth={2}
              />
            </g>
          )}

          {/* X-axis hour labels */}
          {xTicks.map((hour) => {
            const entry = chartData.points.find((p) => p.pt.hour === hour);
            if (!entry) return null;
            return (
              <text
                key={`tick-${hour}`}
                x={entry.x}
                y={VIEW_H - 7}
                textAnchor="middle"
                fontSize={9.5}
                fill="var(--ink-muted)"
                className="tabular-nums"
              >
                {formatHourLabel(hour)}
              </text>
            );
          })}

          {/* Invisible interactive hit columns */}
          {chartData.points.map(({ pt, x }) => {
            const colW = PLOT_W / Math.max(1, hourly.length);
            return (
              <rect
                key={`hit-${pt.hour}`}
                x={x - colW / 2}
                y={PAD_TOP}
                width={colW}
                height={PLOT_H}
                fill="transparent"
                className="cursor-crosshair"
                onMouseEnter={() => setHoveredHour(pt.hour)}
                onClick={() =>
                  setHoveredHour((prev) => (prev === pt.hour ? null : pt.hour))
                }
              />
            );
          })}
        </svg>
      </div>

      {/* Bottom readout strip */}
      <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-[var(--border)] text-[11px] text-muted">
        <div className="flex flex-wrap items-center gap-3 tabular-nums">
          <span className="font-semibold text-[var(--ink)]">
            {formatHourLabel(activePoint.hour)}
            {isToday && hoveredHour === null && activePoint.hour === currentHour
              ? ' (now)'
              : ''}
          </span>
          <span className="inline-flex items-center gap-1">
            <Thermometer size={11} />
            {Math.round(activePoint.temperature)}°{weather.unit}
          </span>
          <span className="inline-flex items-center gap-1 text-sky-700">
            <Droplets size={11} />
            {activePoint.precipitation_mm} mm · {activePoint.precipitation_prob}%
          </span>
        </div>

        {windowSummary.rainyWindows.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5 tabular-nums">
            <span>Rain windows:</span>
            {windowSummary.rainyWindows.slice(0, 3).map((w) => (
              <span
                key={w}
                className="px-1.5 py-0.5 rounded bg-[var(--surface)] text-[var(--ink)]"
              >
                {w}
              </span>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}
