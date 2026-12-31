import { useState } from "react";
import type {
  ActiveCaffeinePoint,
  DailyPoint,
  RankedItem,
  StackedBucket,
} from "../lib/analytics";

const COLORS = {
  coffee: "#e6be9a",
  energy: "#f6b6cf",
  other: "#6fd4b8",
  line: "#f6b6cf",
  lineSecondary: "#6fd4b8",
  grid: "rgba(130, 185, 168, 0.14)",
  axis: "#8db3a7",
};

interface StackedBarChartProps {
  title: string;
  subtitle: string;
  buckets: StackedBucket[];
  compactLabels?: boolean;
}

export function StackedBarChart({
  title,
  subtitle,
  buckets,
  compactLabels = false,
}: StackedBarChartProps) {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const w = 640;
  const h = 220;
  const pad = { top: 18, right: 12, bottom: 32, left: 36 };
  const plotW = w - pad.left - pad.right;
  const plotH = h - pad.top - pad.bottom;

  const maxVal = Math.max(
    1,
    ...buckets.map((b) => b.coffee + b.energy + b.other),
  );
  const barStep = buckets.length > 0 ? plotW / buckets.length : plotW;
  const barW = Math.max(6, Math.min(34, barStep * 0.68));

  const active = hoveredIdx !== null ? buckets[hoveredIdx] : null;

  return (
    <section className="chart-card">
      <div className="chart-header">
        <div>
          <h3>{title}</h3>
          <p className="chart-sub">{subtitle}</p>
        </div>
        <div className="chart-legend">
          <span><i style={{ background: COLORS.coffee }} />Coffee</span>
          <span><i style={{ background: COLORS.energy }} />Energy</span>
          <span><i style={{ background: COLORS.other }} />Other</span>
        </div>
      </div>

      <div className={`chart-tooltip-bar ${active ? "active" : "idle"}`}>
        {active ? (
          <>
            <strong>{active.label}:</strong> {active.coffee + active.energy + active.other} total (
            {active.coffee} coffee · {active.energy} energy · {active.other} other ·{" "}
            {Math.round(active.caffeineMg)} mg)
          </>
        ) : (
          <span>Hover or tap a bar to inspect exact counts</span>
        )}
      </div>

      {buckets.length === 0 ? (
        <div className="empty-chart">No entries in selected range.</div>
      ) : (
        <svg viewBox={`0 0 ${w} ${h}`} className="chart-svg">
          {[0, 0.25, 0.5, 0.75, 1].map((frac) => {
            const y = pad.top + plotH * (1 - frac);
            const val = Math.round(maxVal * frac);
            return (
              <g key={frac}>
                <line x1={pad.left} y1={y} x2={w - pad.right} y2={y} stroke={COLORS.grid} />
                <text x={pad.left - 8} y={y + 4} textAnchor="end" fill={COLORS.axis} fontSize="10">
                  {val}
                </text>
              </g>
            );
          })}

          {buckets.map((b, i) => {
            const x = pad.left + i * barStep + (barStep - barW) / 2;
            const hCoffee = (b.coffee / maxVal) * plotH;
            const hEnergy = (b.energy / maxVal) * plotH;
            const hOther = (b.other / maxVal) * plotH;

            const yCoffee = pad.top + plotH - hCoffee;
            const yEnergy = yCoffee - hEnergy;
            const yOther = yEnergy - hOther;
            const showLabel =
              !compactLabels || buckets.length <= 12 || i % 2 === 0;

            return (
              <g
                key={b.key}
                onMouseEnter={() => setHoveredIdx(i)}
                onMouseLeave={() => setHoveredIdx(null)}
                onClick={() => setHoveredIdx(hoveredIdx === i ? null : i)}
                style={{ cursor: "pointer" }}
              >
                <rect
                  x={pad.left + i * barStep}
                  y={pad.top}
                  width={barStep}
                  height={plotH}
                  fill={hoveredIdx === i ? "rgba(246, 182, 207, 0.08)" : "transparent"}
                />
                {hCoffee > 0 && (
                  <rect x={x} y={yCoffee} width={barW} height={hCoffee} rx="2" fill={COLORS.coffee} />
                )}
                {hEnergy > 0 && (
                  <rect x={x} y={yEnergy} width={barW} height={hEnergy} rx="2" fill={COLORS.energy} />
                )}
                {hOther > 0 && (
                  <rect x={x} y={yOther} width={barW} height={hOther} rx="2" fill={COLORS.other} />
                )}
                {showLabel && (
                  <text
                    x={x + barW / 2}
                    y={h - 10}
                    textAnchor="middle"
                    fill={COLORS.axis}
                    fontSize="10"
                  >
                    {b.label}
                  </text>
                )}
              </g>
            );
          })}
        </svg>
      )}
    </section>
  );
}

interface DonutChartProps {
  title: string;
  subtitle: string;
  coffee: number;
  energy: number;
  other: number;
}

export function DonutChart({ title, subtitle, coffee, energy, other }: DonutChartProps) {
  const total = coffee + energy + other;
  const r = 64;
  const circ = 2 * Math.PI * r;

  const segments = [
    { label: "Coffee", count: coffee, color: COLORS.coffee },
    { label: "Energy Drink", count: energy, color: COLORS.energy },
    { label: "Other", count: other, color: COLORS.other },
  ];

  let offset = 0;

  return (
    <section className="chart-card">
      <div className="chart-header">
        <div>
          <h3>{title}</h3>
          <p className="chart-sub">{subtitle}</p>
        </div>
      </div>

      {total === 0 ? (
        <div className="empty-chart">No entries in selected range.</div>
      ) : (
        <div className="donut-layout">
          <svg viewBox="0 0 180 180" className="donut-svg">
            <circle cx="90" cy="90" r={r} fill="none" stroke="rgba(255,255,255,0.06)" strokeWidth="22" />
            {segments.map((seg) => {
              const frac = seg.count / total;
              const dash = frac * circ;
              const el = (
                <circle
                  key={seg.label}
                  cx="90"
                  cy="90"
                  r={r}
                  fill="none"
                  stroke={seg.color}
                  strokeWidth="22"
                  strokeDasharray={`${dash} ${circ - dash}`}
                  strokeDashoffset={-offset}
                  transform="rotate(-90 90 90)"
                />
              );
              offset += dash;
              return el;
            })}
            <text x="90" y="86" textAnchor="middle" fill="#f4faf7" fontSize="22" fontWeight="700">
              {total}
            </text>
            <text x="90" y="104" textAnchor="middle" fill="#8db3a7" fontSize="11">
              drinks
            </text>
          </svg>

          <div className="donut-stats">
            {segments.map((seg) => {
              const pct = ((seg.count / total) * 100).toFixed(1);
              return (
                <div key={seg.label} className="donut-stat-row">
                  <span className="donut-dot" style={{ background: seg.color }} />
                  <span className="donut-name">{seg.label}</span>
                  <strong>{seg.count}</strong>
                  <span className="donut-pct">{pct}%</span>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </section>
  );
}

interface AreaLinePoint {
  label: string;
  value: number;
  secondary?: number;
  highlight?: boolean;
}

interface AreaLineChartProps {
  title: string;
  subtitle: string;
  points: AreaLinePoint[];
  unit: string;
  referenceValue?: number;
  referenceLabel?: string;
  color?: string;
  secondaryLabel?: string;
}

export function AreaLineChart({
  title,
  subtitle,
  points,
  unit,
  referenceValue,
  referenceLabel,
  color = COLORS.line,
  secondaryLabel,
}: AreaLineChartProps) {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const w = 640;
  const h = 220;
  const pad = { top: 20, right: 16, bottom: 32, left: 48 };
  const plotW = w - pad.left - pad.right;
  const plotH = h - pad.top - pad.bottom;

  const maxVal = Math.max(
    referenceValue ?? 0,
    10,
    ...points.map((p) => Math.max(p.value, p.secondary ?? 0)),
  );

  const xAt = (i: number) =>
    points.length <= 1 ? pad.left + plotW / 2 : pad.left + (i / (points.length - 1)) * plotW;
  const yAt = (v: number) => pad.top + plotH - (v / maxVal) * plotH;

  const linePath = points
    .map((p, i) => `${i === 0 ? "M" : "L"} ${xAt(i).toFixed(1)} ${yAt(p.value).toFixed(1)}`)
    .join(" ");

  const areaPath =
    points.length > 0
      ? `${linePath} L ${xAt(points.length - 1).toFixed(1)} ${pad.top + plotH} L ${xAt(0).toFixed(1)} ${pad.top + plotH} Z`
      : "";

  const secondaryPath =
    secondaryLabel && points.length > 0
      ? points
          .map(
            (p, i) =>
              `${i === 0 ? "M" : "L"} ${xAt(i).toFixed(1)} ${yAt(p.secondary ?? 0).toFixed(1)}`,
          )
          .join(" ")
      : "";

  const nowIdx = points.findIndex((p) => p.highlight);
  const active = hoveredIdx !== null ? points[hoveredIdx] : null;
  const labelStride = Math.max(1, Math.ceil(points.length / 8));
  const gradId = `area-${title.replace(/[^a-z0-9]/gi, "")}`;

  return (
    <section className="chart-card">
      <div className="chart-header">
        <div>
          <h3>{title}</h3>
          <p className="chart-sub">{subtitle}</p>
        </div>
        {secondaryLabel && (
          <div className="chart-legend">
            <span><i style={{ background: color }} />Primary</span>
            <span><i style={{ background: COLORS.lineSecondary }} />{secondaryLabel}</span>
          </div>
        )}
      </div>

      <div className={`chart-tooltip-bar ${active ? "active" : "idle"}`}>
        {active ? (
          <>
            <strong>{active.label}:</strong> {Math.round(active.value)} {unit}
            {active.secondary !== undefined && secondaryLabel
              ? ` · ${secondaryLabel}: ${Math.round(active.secondary)} ${unit}`
              : ""}
          </>
        ) : (
          <span>Hover or tap the chart to inspect exact {unit}</span>
        )}
      </div>

      {points.length === 0 ? (
        <div className="empty-chart">No entries in selected range.</div>
      ) : (
        <svg viewBox={`0 0 ${w} ${h}`} className="chart-svg">
          <defs>
            <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={color} stopOpacity="0.38" />
              <stop offset="100%" stopColor={color} stopOpacity="0.02" />
            </linearGradient>
          </defs>

          {[0, 0.25, 0.5, 0.75, 1].map((frac) => {
            const y = pad.top + plotH * (1 - frac);
            return (
              <g key={frac}>
                <line x1={pad.left} y1={y} x2={w - pad.right} y2={y} stroke={COLORS.grid} />
                <text x={pad.left - 8} y={y + 4} textAnchor="end" fill={COLORS.axis} fontSize="10">
                  {Math.round(maxVal * frac)}
                </text>
              </g>
            );
          })}

          {referenceValue !== undefined && (
            <g>
              <line
                x1={pad.left}
                y1={yAt(referenceValue)}
                x2={w - pad.right}
                y2={yAt(referenceValue)}
                stroke="#f6b6cf"
                strokeDasharray="5 4"
                strokeOpacity="0.65"
              />
              <text
                x={w - pad.right}
                y={yAt(referenceValue) - 5}
                textAnchor="end"
                fill="#f6b6cf"
                fontSize="10"
              >
                {referenceLabel ?? `${referenceValue} ${unit}`}
              </text>
            </g>
          )}

          <path d={areaPath} fill={`url(#${gradId})`} />
          <path d={linePath} fill="none" stroke={color} strokeWidth="2.4" strokeLinejoin="round" />

          {secondaryPath && (
            <path
              d={secondaryPath}
              fill="none"
              stroke={COLORS.lineSecondary}
              strokeWidth="2.2"
              strokeLinejoin="round"
            />
          )}

          {nowIdx >= 0 && (
            <g>
              <line
                x1={xAt(nowIdx)}
                y1={pad.top}
                x2={xAt(nowIdx)}
                y2={pad.top + plotH}
                stroke="#6fd4b8"
                strokeDasharray="4 3"
                strokeWidth="1.5"
              />
              <circle cx={xAt(nowIdx)} cy={yAt(points[nowIdx].value)} r="5" fill="#6fd4b8" stroke="#0f1f1b" strokeWidth="2" />
              <text x={xAt(nowIdx) + 6} y={pad.top + 12} fill="#6fd4b8" fontSize="10" fontWeight="700">
                NOW
              </text>
            </g>
          )}

          {points.map((p, i) => {
            const x = xAt(i);
            const y = yAt(p.value);
            return (
              <g key={`${p.label}-${i}`}>
                {i % labelStride === 0 && (
                  <text x={x} y={h - 10} textAnchor="middle" fill={COLORS.axis} fontSize="10">
                    {p.label}
                  </text>
                )}
                {points.length <= 24 && (
                  <circle cx={x} cy={y} r={hoveredIdx === i ? 5 : 3} fill={color} />
                )}
                <rect
                  x={x - plotW / Math.max(1, points.length) / 2}
                  y={pad.top}
                  width={Math.max(8, plotW / Math.max(1, points.length))}
                  height={plotH}
                  fill="transparent"
                  onMouseEnter={() => setHoveredIdx(i)}
                  onMouseLeave={() => setHoveredIdx(null)}
                  onClick={() => setHoveredIdx(hoveredIdx === i ? null : i)}
                  style={{ cursor: "pointer" }}
                />
              </g>
            );
          })}
        </svg>
      )}
    </section>
  );
}

interface HorizontalBarChartProps {
  title: string;
  subtitle: string;
  items: RankedItem[];
  barColor?: string;
}

export function HorizontalBarChart({
  title,
  subtitle,
  items,
  barColor = COLORS.energy,
}: HorizontalBarChartProps) {
  const maxCount = Math.max(1, ...items.map((x) => x.count));

  return (
    <section className="chart-card">
      <div className="chart-header">
        <div>
          <h3>{title}</h3>
          <p className="chart-sub">{subtitle}</p>
        </div>
      </div>

      {items.length === 0 ? (
        <div className="empty-chart">No entries in selected range.</div>
      ) : (
        <div className="hbar-list">
          {items.map((item) => {
            const pct = (item.count / maxCount) * 100;
            return (
              <div key={item.label} className="hbar-row">
                <div className="hbar-meta">
                  <span className="hbar-label" title={item.label}>
                    {item.label}
                  </span>
                  <span className="hbar-count">
                    <strong>{item.count}</strong> · {Math.round(item.caffeineMg).toLocaleString()} mg
                  </span>
                </div>
                <div className="hbar-track">
                  <div
                    className="hbar-fill"
                    style={{ width: `${Math.max(3, pct)}%`, background: barColor }}
                  />
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}

interface DailyHeatmapProps {
  title: string;
  subtitle: string;
  dailyPoints: DailyPoint[];
}

export function DailyHeatmap({ title, subtitle, dailyPoints }: DailyHeatmapProps) {
  const [selected, setSelected] = useState<DailyPoint | null>(null);
  // Display up to the last 365 days in the selected range
  const sliced = dailyPoints.slice(-371);

  const levelFor = (mg: number): number => {
    if (mg <= 0) return 0;
    if (mg < 100) return 1;
    if (mg < 220) return 2;
    if (mg < 350) return 3;
    return 4;
  };

  return (
    <section className="chart-card chart-card-wide">
      <div className="chart-header">
        <div>
          <h3>{title}</h3>
          <p className="chart-sub">{subtitle}</p>
        </div>
        <div className="heatmap-legend">
          <span>0 mg</span>
          {[0, 1, 2, 3, 4].map((lv) => (
            <i key={lv} className={`heat-cell heat-l${lv}`} />
          ))}
          <span>350+ mg</span>
        </div>
      </div>

      <div className={`chart-tooltip-bar ${selected ? "active" : "idle"}`}>
        {selected ? (
          <>
            <strong>{selected.date}:</strong> {selected.caffeineMg} mg across {selected.drinks}{" "}
            {selected.drinks === 1 ? "drink" : "drinks"}
          </>
        ) : (
          <span>Hover or tap a day tile to inspect daily total</span>
        )}
      </div>

      {sliced.length === 0 ? (
        <div className="empty-chart">No days in selected range.</div>
      ) : (
        <div className="heatmap-scroll">
          <div className="heatmap-grid">
            {sliced.map((p) => (
              <button
                key={p.date}
                type="button"
                className={`heat-cell heat-l${levelFor(p.caffeineMg)} ${
                  selected?.date === p.date ? "heat-selected" : ""
                }`}
                title={`${p.date}: ${p.caffeineMg} mg (${p.drinks} drinks)`}
                onMouseEnter={() => setSelected(p)}
                onClick={() => setSelected(p)}
                aria-label={`${p.date}: ${p.caffeineMg} mg`}
              />
            ))}
          </div>
        </div>
      )}
    </section>
  );
}

interface LatestDrinkScatterProps {
  title: string;
  subtitle: string;
  dailyPoints: DailyPoint[];
}

export function LatestDrinkScatter({
  title,
  subtitle,
  dailyPoints,
}: LatestDrinkScatterProps) {
  const activeDays = dailyPoints.filter((d) => d.latestHour !== null);
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const w = 640;
  const h = 210;
  const pad = { top: 18, right: 16, bottom: 30, left: 46 };
  const plotW = w - pad.left - pad.right;
  const plotH = h - pad.top - pad.bottom;

  const xAt = (i: number) =>
    activeDays.length <= 1
      ? pad.left + plotW / 2
      : pad.left + (i / (activeDays.length - 1)) * plotW;
  const yAt = (hour: number) => pad.top + plotH - (hour / 24) * plotH;

  const formatDecHour = (val: number) => {
    const hh = Math.floor(val);
    const mm = Math.round((val - hh) * 60);
    return `${String(hh).padStart(2, "0")}:${String(mm).padStart(2, "0")}`;
  };

  const active = hoveredIdx !== null ? activeDays[hoveredIdx] : null;

  return (
    <section className="chart-card">
      <div className="chart-header">
        <div>
          <h3>{title}</h3>
          <p className="chart-sub">{subtitle}</p>
        </div>
      </div>

      <div className={`chart-tooltip-bar ${active && active.latestHour !== null ? "active" : "idle"}`}>
        {active && active.latestHour !== null ? (
          <>
            <strong>{active.date}:</strong> latest drink at {formatDecHour(active.latestHour)} (
            {active.caffeineMg} mg total)
          </>
        ) : (
          <span>Hover or tap a dot to inspect that day&apos;s latest drink</span>
        )}
      </div>

      {activeDays.length === 0 ? (
        <div className="empty-chart">No drinks logged in selected range.</div>
      ) : (
        <svg viewBox={`0 0 ${w} ${h}`} className="chart-svg">
          {[6, 12, 18, 22, 24].map((hr) => {
            const y = yAt(hr);
            return (
              <g key={hr}>
                <line
                  x1={pad.left}
                  y1={y}
                  x2={w - pad.right}
                  y2={y}
                  stroke={hr === 18 ? "rgba(246, 182, 207, 0.35)" : COLORS.grid}
                  strokeDasharray={hr === 18 ? "4 4" : undefined}
                />
                <text x={pad.left - 8} y={y + 4} textAnchor="end" fill={COLORS.axis} fontSize="10">
                  {String(hr % 24).padStart(2, "0")}:00
                </text>
              </g>
            );
          })}

          {activeDays.map((d, i) => {
            const hr = d.latestHour ?? 0;
            const late = hr >= 18;
            return (
              <circle
                key={d.date}
                cx={xAt(i)}
                cy={yAt(hr)}
                r={hoveredIdx === i ? 5.5 : 3.2}
                fill={late ? COLORS.energy : COLORS.other}
                opacity={hoveredIdx === i ? 1 : 0.78}
                onMouseEnter={() => setHoveredIdx(i)}
                onMouseLeave={() => setHoveredIdx(null)}
                onClick={() => setHoveredIdx(i)}
                style={{ cursor: "pointer" }}
              />
            );
          })}
        </svg>
      )}
    </section>
  );
}

export function ActiveCaffeineChart({
  points,
  currentMg,
  bedtimeMg,
  bedtimeLabel,
}: {
  points: ActiveCaffeinePoint[];
  currentMg: number;
  bedtimeMg: number;
  bedtimeLabel: string;
}) {
  return (
    <AreaLineChart
      title="Live Active Caffeine (~5h Half-Life)"
      subtitle={`Estimated now: ${currentMg} mg · Projected at ${bedtimeLabel}: ${bedtimeMg} mg`}
      points={points.map((p) => ({
        label: p.label,
        value: p.mg,
        highlight: p.isNow,
      }))}
      unit="mg"
      referenceValue={50}
      referenceLabel="50 mg sleep-friendly zone"
      color="#6fd4b8"
    />
  );
}
