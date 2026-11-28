/** Small labelled form controls used by the step panels. `setting` adds the SPEC §13 help as a tooltip. */
import { settingHelp } from '@hindsight/core';
import { useId } from 'react';

export function Range(props: {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  onChange: (v: number) => void;
  format?: (v: number) => string;
  hint?: string;
  setting?: string;
}) {
  const id = useId();
  const fmt = props.format ?? ((v: number) => String(v));
  const help = props.setting ? settingHelp(props.setting) : undefined;
  return (
    <div className="field" title={help}>
      <label className="row" htmlFor={id}>
        <span className="label">{props.label}</span>
        <input
          id={id}
          type="range"
          min={props.min}
          max={props.max}
          step={props.step}
          value={props.value}
          onChange={(e) => props.onChange(Number(e.target.value))}
        />
        <span className="mono val">{fmt(props.value)}</span>
      </label>
      {props.hint && <small className="dim">{props.hint}</small>}
    </div>
  );
}

export function Radios<T extends string>(props: {
  legend: string;
  name: string;
  value: T;
  options: Array<{ value: T; label: string; hint?: string }>;
  onChange: (v: T) => void;
  setting?: string;
}) {
  return (
    <fieldset title={props.setting ? settingHelp(props.setting) : undefined}>
      <legend>{props.legend}</legend>
      {props.options.map((o) => (
        <label key={o.value} className="radio">
          <input
            type="radio"
            name={props.name}
            value={o.value}
            checked={props.value === o.value}
            onChange={() => props.onChange(o.value)}
          />
          <span>
            {o.label}
            {o.hint && <small>{o.hint}</small>}
          </span>
        </label>
      ))}
    </fieldset>
  );
}

export function Select<T extends string>(props: {
  label: string;
  value: T;
  options: Array<{ value: T; label: string }>;
  onChange: (v: T) => void;
  setting?: string;
}) {
  const id = useId();
  const help = props.setting ? settingHelp(props.setting) : undefined;
  return (
    <label className="row field" htmlFor={id} title={help}>
      <span className="label">{props.label}</span>
      <select id={id} value={props.value} onChange={(e) => props.onChange(e.target.value as T)}>
        {props.options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </label>
  );
}

export const seconds = (v: number) => `${v.toFixed(1)} s`;
export const percent = (v: number) => `${Math.round(v * 100)}%`;
