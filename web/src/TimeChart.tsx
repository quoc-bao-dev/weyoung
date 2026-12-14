import { useEffect, useRef, useState } from 'react';

const HEIGHT = 210;
const PAD = { top: 12, right: 12, bottom: 26, left: 46 };
const clock = new Intl.DateTimeFormat('vi-VN', { hour: '2-digit', minute: '2-digit' });
const clockSeconds = new Intl.DateTimeFormat('vi-VN', { timeStyle: 'medium' });

interface Props {
  title: string;
  points: { time: number; value: number }[];
  from: number;
  to: number;
  max: number;
  ticks: number[];
  format: (value: number) => string;
  formatTick: (value: number) => string;
}

export function TimeChart({ title, points, from, to, max, ticks, format, formatTick }: Props) {
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(600);
  const [hoverTime, setHoverTime] = useState<number | null>(null);

  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => setWidth(entry!.contentRect.width));
    observer.observe(box.current!);
    return () => observer.disconnect();
  }, []);

  const x = (time: number) => PAD.left + ((time - from) / (to - from)) * (width - PAD.left - PAD.right);
  const y = (value: number) => HEIGHT - PAD.bottom - (value / max) * (HEIGHT - PAD.top - PAD.bottom);

  const last = points.at(-1);
  const line = points.map((p, i) => `${i ? 'L' : 'M'}${x(p.time).toFixed(1)} ${y(p.value).toFixed(1)}`).join('');
  const area = last ? `${line}L${x(last.time)} ${y(0)}L${x(points[0]!.time)} ${y(0)}Z` : '';
  const nearest = (time: number) =>
    points.reduce((best, p) => (Math.abs(p.time - time) < Math.abs(best.time - time) ? p : best));
  const hover = hoverTime !== null && last ? nearest(hoverTime) : null;
  const mark = hover ?? last;

  return (
    <figure className="chart">
      <figcaption>
        {title} <strong>{last ? format(last.value) : 'Đang đo'}</strong>
      </figcaption>
      <div
        ref={box}
        className="plot"
        tabIndex={0}
        role="group"
        aria-label={`Biểu đồ ${title}. Dùng phím mũi tên trái, phải để xem từng thời điểm.`}
        onPointerMove={(event) => {
          const left = event.clientX - event.currentTarget.getBoundingClientRect().left;
          setHoverTime(from + ((left - PAD.left) / (width - PAD.left - PAD.right)) * (to - from));
        }}
        onPointerLeave={() => setHoverTime(null)}
        onBlur={() => setHoverTime(null)}
        onKeyDown={(event) => {
          const step = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
          if (!step || !mark) return;
          event.preventDefault();
          const next = points[points.indexOf(mark) + step];
          if (next) setHoverTime(next.time);
        }}
      >
        <svg width={width} height={HEIGHT} aria-hidden="true">
          {ticks.map((tick) => (
            <g key={tick}>
              <line className="grid" x1={PAD.left} x2={width - PAD.right} y1={y(tick)} y2={y(tick)} />
              <text x={PAD.left - 8} y={y(tick) + 4} textAnchor="end">
                {formatTick(tick)}
              </text>
            </g>
          ))}
          {[0, 0.5, 1].map((part) => (
            <text
              key={part}
              x={x(from + part * (to - from))}
              y={HEIGHT - 6}
              textAnchor={part === 0 ? 'start' : part === 1 ? 'end' : 'middle'}
            >
              {clock.format(from + part * (to - from))}
            </text>
          ))}
          <path className="area" d={area} />
          <path className="line" d={line} />
          {hover && <line className="crosshair" x1={x(hover.time)} x2={x(hover.time)} y1={PAD.top} y2={y(0)} />}
          {mark && <circle className="dot" cx={x(mark.time)} cy={y(mark.value)} r={5} />}
        </svg>
        {hover && (
          <div className="tooltip" role="status" style={{ left: Math.min(Math.max(x(hover.time), 60), width - 60) }}>
            <strong>{format(hover.value)}</strong>
            {clockSeconds.format(hover.time)}
          </div>
        )}
      </div>
    </figure>
  );
}
