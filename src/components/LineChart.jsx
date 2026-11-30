import { useState } from 'react';

/**
 * Lightweight, zero-dependency responsive SVG line chart with optional secondary trend line.
 * points: [{ label: string, value: number, sublabel?: string }]
 * trendPoints?: [{ value: number | null }] (aligned 1:1 with points)
 */
export default function LineChart({
  points = [],
  trendPoints = null,
  unit = 'lb',
  color = '#2563eb',
  trendColor = '#f59e0b',
  height = 176,
  emptyText = 'Not enough data yet.',
}) {
  const [activeIdx, setActiveIdx] = useState(null);

  if (!points.length) {
    return (
      <div className="flex items-center justify-center rounded-2xl bg-zinc-50 dark:bg-zinc-800/50 text-sm text-zinc-500" style={{ height }}>
        {emptyText}
      </div>
    );
  }

  const width = 340;
  const padL = 38;
  const padR = 14;
  const padT = 16;
  const padB = 26;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;

  const allVals = [
    ...points.map((p) => p.value),
    ...(trendPoints ? trendPoints.map((t) => t?.value).filter((v) => v != null) : []),
  ];
  let minV = Math.min(...allVals);
  let maxV = Math.max(...allVals);
  if (minV === maxV) {
    minV = Math.max(0, minV - 5);
    maxV = maxV + 5;
  } else {
    const margin = (maxV - minV) * 0.12;
    minV = Math.max(0, minV - margin);
    maxV = maxV + margin;
  }

  const xFor = (i) => (points.length === 1 ? padL + plotW / 2 : padL + (i / (points.length - 1)) * plotW);
  const yFor = (v) => padT + plotH - ((v - minV) / (maxV - minV)) * plotH;

  const linePath = points
    .map((p, i) => `${i === 0 ? 'M' : 'L'} ${xFor(i).toFixed(1)} ${yFor(p.value).toFixed(1)}`)
    .join(' ');

  const areaPath =
    points.length > 1
      ? `${linePath} L ${xFor(points.length - 1).toFixed(1)} ${(padT + plotH).toFixed(1)} L ${xFor(0).toFixed(1)} ${(padT + plotH).toFixed(1)} Z`
      : '';

  const trendPath = trendPoints
    ? trendPoints
        .map((t, i) => (t?.value == null ? null : `${i === 0 || trendPoints[i - 1]?.value == null ? 'M' : 'L'} ${xFor(i).toFixed(1)} ${yFor(t.value).toFixed(1)}`))
        .filter(Boolean)
        .join(' ')
    : '';

  const selected = activeIdx != null && points[activeIdx] ? points[activeIdx] : points[points.length - 1];
  const selectedIdx = activeIdx != null && points[activeIdx] ? activeIdx : points.length - 1;

  return (
    <div className="space-y-1.5">
      <div className="flex items-baseline justify-between text-xs">
        <span className="font-semibold text-zinc-900 dark:text-zinc-100 tabular-nums">
          {Number.isInteger(selected.value) ? selected.value : selected.value.toFixed(1)} {unit}
          {selected.sublabel ? <span className="font-normal text-zinc-500"> · {selected.sublabel}</span> : null}
        </span>
        <span className="text-zinc-500">{selected.label}</span>
      </div>

      <svg viewBox={`0 0 ${width} ${height}`} className="w-full h-auto select-none overflow-visible">
        <defs>
          <linearGradient id={`grad-${color.replace('#', '')}`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={color} stopOpacity="0.22" />
            <stop offset="100%" stopColor={color} stopOpacity="0" />
          </linearGradient>
        </defs>

        {/* Horizontal gridlines */}
        {[0, 0.5, 1].map((t) => {
          const y = padT + plotH * t;
          const val = maxV - (maxV - minV) * t;
          return (
            <g key={t}>
              <line x1={padL} x2={width - padR} y1={y} y2={y} className="stroke-zinc-200 dark:stroke-zinc-800" strokeWidth="1" />
              <text x={padL - 6} y={y + 3.5} textAnchor="end" className="fill-zinc-400 text-[10px] tabular-nums">
                {Math.round(val)}
              </text>
            </g>
          );
        })}

        {areaPath && <path d={areaPath} fill={`url(#grad-${color.replace('#', '')})`} />}
        {points.length > 1 && <path d={linePath} fill="none" stroke={color} strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />}
        {trendPath && (
          <path d={trendPath} fill="none" stroke={trendColor} strokeWidth="2" strokeDasharray="4 3" strokeLinecap="round" strokeLinejoin="round" />
        )}

        {/* Data points & touch targets */}
        {points.map((p, i) => {
          const cx = xFor(i);
          const cy = yFor(p.value);
          const isSel = i === selectedIdx;
          return (
            <g key={i} className="cursor-pointer" onClick={() => setActiveIdx(i)}>
              <circle cx={cx} cy={cy} r={14} fill="transparent" />
              {(points.length <= 24 || isSel) && (
                <circle
                  cx={cx}
                  cy={cy}
                  r={isSel ? 4.5 : 3}
                  fill={isSel ? color : '#ffffff'}
                  stroke={color}
                  strokeWidth={isSel ? 2 : 1.75}
                />
              )}
            </g>
          );
        })}

        {/* X-axis start and end labels */}
        <text x={padL} y={height - 5} textAnchor="start" className="fill-zinc-400 text-[10px]">
          {points[0].label}
        </text>
        {points.length > 1 && (
          <text x={width - padR} y={height - 5} textAnchor="end" className="fill-zinc-400 text-[10px]">
            {points[points.length - 1].label}
          </text>
        )}
      </svg>
    </div>
  );
}
