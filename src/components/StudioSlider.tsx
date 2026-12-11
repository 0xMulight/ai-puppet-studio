import React, { useId } from 'react';

interface StudioSliderProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  defaultValue?: number;
  tone?: 'pink' | 'cyan' | 'purple';
  unit?: string;
  onChange: (value: number) => void;
}

export const StudioSlider: React.FC<StudioSliderProps> = ({
  label,
  value,
  min,
  max,
  step = 0.01,
  defaultValue = 0,
  tone = 'pink',
  unit = '',
  onChange,
}) => {
  const id = useId();
  const formatted = Math.abs(max - min) >= 10 ? value.toFixed(1) : value.toFixed(2);

  return (
    <div
      className="flex flex-col gap-0.5 py-0.5 select-none"
      onDoubleClick={() => onChange(defaultValue)}
      title="双击重置为默认值"
    >
      <div className="flex items-center justify-between text-[11px] leading-tight">
        <label htmlFor={id} className="text-[var(--text-secondary)] cursor-pointer truncate pr-2">
          {label}
        </label>
        <span className="font-mono text-[11px] tabular-nums text-[var(--text-primary)] opacity-85">
          {formatted}
          {unit}
        </span>
      </div>
      <input
        id={id}
        type="range"
        className={`studio-range ${tone}`}
        min={min}
        max={max}
        step={step}
        value={value}
        aria-valuetext={`${formatted}${unit}`}
        style={
          {
            '--attr-min': min,
            '--attr-max': max,
            '--control-value': value,
          } as React.CSSProperties
        }
        onChange={(e) => onChange(parseFloat(e.target.value))}
      />
    </div>
  );
};
