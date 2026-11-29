import React from 'react';

interface BarItem {
  label: string;
  value: number;
}

export function HorizontalBarList({
  items,
  emptyLabel = 'No records collected yet',
}: {
  items: BarItem[];
  emptyLabel?: string;
}) {
  if (!items.length) {
    return (
      <div className="py-10 text-center text-xs text-[#63615B] dark:text-[#9C9A92]">
        {emptyLabel}
      </div>
    );
  }
  const max = Math.max(1, ...items.map((i) => i.value));

  return (
    <div className="space-y-3">
      {items.map((item) => (
        <div key={item.label} className="space-y-1">
          <div className="flex items-center justify-between gap-4 text-xs">
            <span className="text-[#141413] dark:text-[#F2F1EC] truncate capitalize">
              {item.label.replace(/-/g, ' ')}
            </span>
            <span className="font-mono tabular-nums text-[#63615B] dark:text-[#9C9A92] shrink-0">
              {item.value}
            </span>
          </div>
          <div className="h-1.5 w-full rounded-full bg-[#ECEAE4] dark:bg-[#262924] overflow-hidden">
            <div
              className="h-full rounded-full bg-[#4A5D4E] dark:bg-[#8BA88E] transition-all duration-300"
              style={{ width: `${Math.max(4, Math.round((item.value / max) * 100))}%` }}
            />
          </div>
        </div>
      ))}
    </div>
  );
}

export function DiscoveryTrendChart({
  data,
}: {
  data: Array<{ day: string; count: number }>;
}) {
  if (!data.length) {
    return (
      <div className="h-44 flex items-center justify-center text-xs text-[#63615B] dark:text-[#9C9A92]">
        Run a discovery campaign to record daily store growth.
      </div>
    );
  }

  const width = 520;
  const height = 160;
  const padX = 24;
  const padY = 18;
  const maxVal = Math.max(1, ...data.map((d) => d.count));

  const points = data.map((d, idx) => {
    const x =
      data.length === 1
        ? width / 2
        : padX + (idx / (data.length - 1)) * (width - padX * 2);
    const y = height - padY - (d.count / maxVal) * (height - padY * 2);
    return { x, y, ...d };
  });

  const linePath = points.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x} ${p.y}`).join(' ');
  const areaPath =
    points.length > 1
      ? `${linePath} L ${points[points.length - 1].x} ${height - padY} L ${points[0].x} ${height - padY} Z`
      : '';

  return (
    <div className="w-full">
      <svg viewBox={`0 0 ${width} ${height}`} className="w-full h-44 overflow-visible" role="img" aria-label="Discovery growth by day">
        <line x1={padX} y1={height - padY} x2={width - padX} y2={height - padY} stroke="currentColor" className="text-[#E5E3DC] dark:text-[#2A2D28]" />
        {areaPath && (
          <path d={areaPath} className="fill-[#4A5D4E]/12 dark:fill-[#8BA88E]/15" />
        )}
        {points.length > 1 && (
          <path d={linePath} fill="none" strokeWidth="2" className="stroke-[#4A5D4E] dark:stroke-[#8BA88E]" />
        )}
        {points.map((p) => (
          <g key={p.day}>
            <circle cx={p.x} cy={p.y} r="3.5" className="fill-[#4A5D4E] dark:fill-[#8BA88E]" />
            <text
              x={p.x}
              y={p.y - 8}
              textAnchor="middle"
              className="fill-[#141413] dark:fill-[#F2F1EC] text-[10px] font-mono"
            >
              {p.count}
            </text>
          </g>
        ))}
      </svg>
      <div className="flex items-center justify-between text-[11px] font-mono text-[#63615B] dark:text-[#9C9A92] mt-1">
        <span>{data[0]?.day}</span>
        <span>{data[data.length - 1]?.day}</span>
      </div>
    </div>
  );
}

export function RateMeter({
  label,
  value,
  subtitle,
}: {
  label: string;
  value: number;
  subtitle: string;
}) {
  const clamped = Math.max(0, Math.min(100, value));
  return (
    <div className="space-y-2">
      <div className="flex items-baseline justify-between gap-4">
        <span className="text-sm font-medium text-[#141413] dark:text-[#F2F1EC]">{label}</span>
        <span className="text-xl font-mono tabular-nums font-medium text-[#141413] dark:text-[#F2F1EC]">
          {clamped}%
        </span>
      </div>
      <div className="h-2 w-full rounded-full bg-[#ECEAE4] dark:bg-[#262924] overflow-hidden">
        <div
          className="h-full rounded-full bg-[#4A5D4E] dark:bg-[#8BA88E] transition-all duration-300"
          style={{ width: `${clamped}%` }}
        />
      </div>
      <p className="text-xs text-[#63615B] dark:text-[#9C9A92]">{subtitle}</p>
    </div>
  );
}
