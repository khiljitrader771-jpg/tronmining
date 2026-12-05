import { useMemo, useState } from 'react';

interface HashrateChartProps {
  currentDailyYieldUsdt: number;
  runningCount: number;
}

type RangeKey = '24h' | '7d' | '30d';

export function HashrateChart({ currentDailyYieldUsdt, runningCount }: HashrateChartProps) {
  const [range, setRange] = useState<RangeKey>('7d');
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  const series = useMemo(() => {
    const baseYield = Math.max(40, currentDailyYieldUsdt || 320);
    const count = range === '24h' ? 12 : range === '7d' ? 14 : 18;
    const points: { label: string; hashratePct: number; yieldUsdt: number }[] = [];

    for (let i = 0; i < count; i++) {
      const wave = Math.sin(i * 0.72) * 0.06 + Math.cos(i * 0.41) * 0.035;
      const factor = runningCount === 0 ? 0.15 : 0.94 + wave + (i / count) * 0.06;
      const yieldVal = Number((baseYield * factor).toFixed(2));
      const hashPct = Number((factor * 100).toFixed(1));
      const label =
        range === '24h'
          ? `${String(i * 2).padStart(2, '0')}:00`
          : range === '7d'
            ? `Day ${Math.floor(i / 2) + 1} ${i % 2 === 0 ? 'AM' : 'PM'}`
            : `D-${count - i}`;
      points.push({ label, hashratePct: hashPct, yieldUsdt: yieldVal });
    }
    return points;
  }, [currentDailyYieldUsdt, runningCount, range]);

  const width = 680;
  const height = 210;
  const padX = 16;
  const padTop = 18;
  const padBottom = 26;

  const minVal = Math.min(...series.map((d) => d.yieldUsdt)) * 0.88;
  const maxVal = Math.max(...series.map((d) => d.yieldUsdt)) * 1.08 || 100;

  const coords = series.map((pt, idx) => {
    const x = padX + (idx / Math.max(1, series.length - 1)) * (width - padX * 2);
    const y =
      padTop +
      (1 - (pt.yieldUsdt - minVal) / Math.max(1, maxVal - minVal)) *
        (height - padTop - padBottom);
    return { ...pt, x, y };
  });

  const linePath = coords
    .map((c, idx) => `${idx === 0 ? 'M' : 'L'} ${c.x.toFixed(1)} ${c.y.toFixed(1)}`)
    .join(' ');

  const areaPath = `${linePath} L ${coords[coords.length - 1].x.toFixed(1)} ${(
    height - padBottom
  ).toFixed(1)} L ${coords[0].x.toFixed(1)} ${(height - padBottom).toFixed(1)} Z`;

  const activePoint = hoverIdx !== null ? coords[hoverIdx] : coords[coords.length - 1];

  return (
    <div className="bg-white dark:bg-[#11192B] border border-slate-200 dark:border-slate-800 rounded-xl p-5">
      <div className="flex flex-wrap items-center justify-between gap-4 mb-4">
        <div>
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Fleet Yield & Hashrate Stability
          </h2>
          <div className="mt-1 flex items-center gap-3 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
            <span>{activePoint.label}</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono text-slate-900 dark:text-slate-100 font-medium">
              {activePoint.yieldUsdt.toFixed(2)} USDT/day
            </span>
            <span aria-hidden="true">·</span>
            <span className="font-mono">{activePoint.hashratePct}% nominal</span>
          </div>
        </div>

        <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-900 rounded-lg border border-slate-200 dark:border-slate-800">
          {(['24h', '7d', '30d'] as RangeKey[]).map((key) => (
            <button
              key={key}
              type="button"
              onClick={() => setRange(key)}
              className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                range === key
                  ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              {key.toUpperCase()}
            </button>
          ))}
        </div>
      </div>

      <div className="relative w-full overflow-hidden">
        <svg
          viewBox={`0 0 ${width} ${height}`}
          className="w-full h-[210px] select-none overflow-visible"
          onMouseLeave={() => setHoverIdx(null)}
        >
          <defs>
            <linearGradient id="yieldAreaGrad" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#EF4444" stopOpacity="0.22" />
              <stop offset="100%" stopColor="#EF4444" stopOpacity="0.0" />
            </linearGradient>
          </defs>

          {[0.25, 0.5, 0.75].map((ratio) => {
            const y = padTop + ratio * (height - padTop - padBottom);
            return (
              <line
                key={ratio}
                x1={padX}
                y1={y}
                x2={width - padX}
                y2={y}
                stroke="currentColor"
                className="text-slate-200 dark:text-slate-800/80"
                strokeDasharray="3 3"
              />
            );
          })}

          <path d={areaPath} fill="url(#yieldAreaGrad)" />
          <path
            d={linePath}
            fill="none"
            stroke="#EF4444"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />

          {coords.map((pt, idx) => (
            <g key={pt.label}>
              <rect
                x={pt.x - (width - padX * 2) / coords.length / 2}
                y={0}
                width={(width - padX * 2) / coords.length}
                height={height}
                fill="transparent"
                onMouseEnter={() => setHoverIdx(idx)}
                className="cursor-crosshair"
              />
              {hoverIdx === idx && (
                <>
                  <line
                    x1={pt.x}
                    y1={padTop}
                    x2={pt.x}
                    y2={height - padBottom}
                    stroke="#64748B"
                    strokeDasharray="2 2"
                    strokeWidth="1"
                  />
                  <circle
                    cx={pt.x}
                    cy={pt.y}
                    r="4.5"
                    className="fill-red-500 stroke-white dark:stroke-[#11192B]"
                    strokeWidth="2"
                  />
                </>
              )}
            </g>
          ))}

          {coords
            .filter((_, i) => i === 0 || i === Math.floor(coords.length / 2) || i === coords.length - 1)
            .map((pt) => (
              <text
                key={pt.label}
                x={pt.x}
                y={height - 6}
                textAnchor="middle"
                className="fill-slate-400 dark:fill-slate-500 text-[10px] font-mono"
              >
                {pt.label}
              </text>
            ))}
        </svg>
      </div>
    </div>
  );
}
