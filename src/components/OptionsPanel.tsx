'use client';

import { useId } from 'react';
import type { Alignment, Direction } from '@/lib/layout';
import { LIMITS, type CombineOptions, type OutputFormat } from '@/lib/options';

interface OptionsPanelProps {
  options: CombineOptions;
  onChange: (patch: Partial<CombineOptions>) => void;
}

const ALIGNMENT_LABELS: Record<Direction, Record<Alignment, string>> = {
  horizontal: { start: 'Top', center: 'Center', end: 'Bottom' },
  vertical: { start: 'Left', center: 'Center', end: 'Right' },
};

export function OptionsPanel({ options, onChange }: OptionsPanelProps) {
  const id = useId();
  const isJpeg = options.format === 'jpeg';

  return (
    <section className="card" aria-labelledby={`${id}-heading`}>
      <h2 id={`${id}-heading`}>Options</h2>

      <RadioGroup<Direction>
        legend="Direction"
        name={`${id}-direction`}
        value={options.direction}
        onChange={(direction) => onChange({ direction })}
        choices={[
          { value: 'horizontal', label: 'Horizontal', hint: 'side by side' },
          { value: 'vertical', label: 'Vertical', hint: 'stacked' },
        ]}
      />

      <RadioGroup<Alignment>
        legend="Align images of different sizes"
        name={`${id}-alignment`}
        value={options.alignment}
        onChange={(alignment) => onChange({ alignment })}
        choices={(['start', 'center', 'end'] as const).map((value) => ({
          value,
          label: ALIGNMENT_LABELS[options.direction][value],
        }))}
      />

      <div className="field-row">
        <NumberField
          label="Edge padding"
          value={options.edgePadding}
          max={LIMITS.maxPadding}
          onChange={(edgePadding) => onChange({ edgePadding })}
        />
        <NumberField label="Gap between images" value={options.gap} max={LIMITS.maxPadding} onChange={(gap) => onChange({ gap })} />
      </div>

      <fieldset className="fieldset">
        <legend>Padding colour</legend>
        <div className="inline-controls">
          <input
            type="color"
            value={options.background}
            onChange={(event) => onChange({ background: event.target.value })}
            disabled={options.transparent && !isJpeg}
            aria-label="Padding colour"
          />
          <code>{options.background}</code>
          <label className="checkbox">
            <input
              type="checkbox"
              checked={options.transparent && !isJpeg}
              disabled={isJpeg}
              onChange={(event) => onChange({ transparent: event.target.checked })}
            />
            Transparent{isJpeg && ' (PNG only)'}
          </label>
        </div>
      </fieldset>

      <RadioGroup<OutputFormat>
        legend="File format"
        name={`${id}-format`}
        value={options.format}
        onChange={(format) => onChange({ format })}
        choices={[
          { value: 'png', label: 'PNG', hint: 'lossless, pixel-exact (recommended)' },
          { value: 'jpeg', label: 'JPEG', hint: 'smaller file, lossy' },
        ]}
      />

      {isJpeg && (
        <>
          <NumberField
            label="JPEG quality"
            unit="%"
            min={1}
            max={100}
            value={options.jpegQuality}
            onChange={(jpegQuality) => onChange({ jpegQuality })}
          />
          <p className="notice warning compact">
            JPEG re-compresses the images, so they will look the same but are not pixel-identical. Use PNG for official
            documents unless the form only accepts JPEG.
          </p>
        </>
      )}
    </section>
  );
}

interface RadioGroupProps<T extends string> {
  legend: string;
  name: string;
  value: T;
  choices: { value: T; label: string; hint?: string }[];
  onChange: (value: T) => void;
}

function RadioGroup<T extends string>({ legend, name, value, choices, onChange }: RadioGroupProps<T>) {
  return (
    <fieldset className="fieldset">
      <legend>{legend}</legend>
      <div className="segmented">
        {choices.map((choice) => (
          <label key={choice.value} className={choice.value === value ? 'is-selected' : undefined}>
            <input
              type="radio"
              name={name}
              value={choice.value}
              checked={choice.value === value}
              onChange={() => onChange(choice.value)}
            />
            <span>{choice.label}</span>
            {choice.hint && <small>{choice.hint}</small>}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

interface NumberFieldProps {
  label: string;
  value: number;
  min?: number;
  max: number;
  unit?: string;
  onChange: (value: number) => void;
}

function NumberField({ label, value, min = 0, max, unit = 'px', onChange }: NumberFieldProps) {
  const id = useId();
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <div className="input-with-unit">
        <input
          id={id}
          type="number"
          inputMode="numeric"
          min={min}
          max={max}
          step={1}
          value={value}
          onChange={(event) => {
            const parsed = Math.round(event.target.valueAsNumber);
            onChange(Number.isNaN(parsed) ? min : Math.min(max, Math.max(min, parsed)));
          }}
        />
        <span aria-hidden="true">{unit}</span>
      </div>
    </div>
  );
}
