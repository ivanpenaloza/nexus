import { useId, useState } from 'react';
import { useStyletron } from 'baseui';

import { CHECK, INPUT } from '../pipelines/control/ui';
import { INK } from '../pipelines/parts';

import type { ReactNode } from 'react';

type Common = { label: string; help?: ReactNode };

/** A name above a control, and what it means under it. */
function Field(props: Common & { children: (ids: { id: string; help: string }) => ReactNode }) {
  const [css] = useStyletron();
  const id = useId();
  const help = `${id}-help`;
  return (
    <div className={css({ minWidth: 0 })}>
      <label
        htmlFor={id}
        className={css({
          display: 'block',
          paddingBottom: '5px',
          fontSize: '14px',
          lineHeight: '20px',
          fontWeight: 600,
          color: INK.strong,
        })}
      >
        {props.label}
      </label>
      {props.children({ id, help })}
      {props.help && <Help id={help}>{props.help}</Help>}
    </div>
  );
}

export function Help({ id, children }: { id?: string; children: ReactNode }) {
  const [css] = useStyletron();
  return (
    <p
      id={id}
      className={css({
        margin: '5px 0 0',
        fontSize: '13px',
        lineHeight: '18px',
        color: INK.soft,
      })}
    >
      {children}
    </p>
  );
}

export function TextField(
  props: Common & { value: string; onChange: (value: string) => void; placeholder?: string }
) {
  const [css] = useStyletron();
  return (
    <Field label={props.label} help={props.help}>
      {({ id, help }) => (
        <input
          id={id}
          type="text"
          maxLength={120}
          aria-describedby={props.help ? help : undefined}
          placeholder={props.placeholder}
          value={props.value}
          onChange={(event) => props.onChange(event.target.value)}
          className={css({ ...INPUT, width: '100%' })}
        />
      )}
    </Field>
  );
}

export function NumberField(
  props: Common & {
    value: number | null;
    min: number;
    max: number;
    /** What the number counts, as "%" or "days". */
    unit: string;
    placeholder?: string;
    onChange: (value: number | null) => void;
  }
) {
  const [css] = useStyletron();
  const { value } = props;
  // What is typed stays as it is, also while it is empty and the form already uses another value.
  const [text, setText] = useState(String(value ?? ''));
  const isTyped = text === '' || Number(text) === value;
  return (
    <Field label={props.label} help={props.help}>
      {({ id, help }) => (
        <span className={css({ display: 'flex', alignItems: 'center', gap: '8px' })}>
          <input
            id={id}
            type="number"
            min={props.min}
            max={props.max}
            aria-describedby={props.help ? help : undefined}
            placeholder={props.placeholder}
            value={isTyped ? text : (value ?? '')}
            onChange={(event) => {
              setText(event.target.value);
              props.onChange(event.target.value === '' ? null : Number(event.target.value));
            }}
            onBlur={() => setText(String(value ?? ''))}
            className={css({ ...INPUT, width: '110px' })}
          />
          <span className={css({ fontSize: '14px', color: INK.soft })}>{props.unit}</span>
        </span>
      )}
    </Field>
  );
}

export type Option = { id: string; label: string };

export function SelectField(
  props: Common & {
    options: Option[];
    value: string | null;
    onChange: (value: string | null) => void;
    /** The choice of having none; without it, one must be chosen. */
    none?: string;
  }
) {
  const [css] = useStyletron();
  return (
    <Field label={props.label} help={props.help}>
      {({ id, help }) => (
        <select
          id={id}
          aria-describedby={props.help ? help : undefined}
          value={props.value ?? ''}
          onChange={(event) => props.onChange(event.target.value || null)}
          className={css({ ...INPUT, width: '100%' })}
        >
          {props.none !== undefined ? (
            <option value="">{props.none}</option>
          ) : (
            props.value === null && <option value="">Choose one</option>
          )}
          {props.options.map((option) => (
            <option key={option.id} value={option.id}>
              {option.label}
            </option>
          ))}
        </select>
      )}
    </Field>
  );
}

/** Any number of things from a short list, each one with its box. */
export function Checks(props: {
  label: string;
  options: Option[];
  value: string[];
  onChange: (value: string[]) => void;
  help?: ReactNode;
}) {
  const [css] = useStyletron();
  const { options, value } = props;
  return (
    <fieldset className={css({ minWidth: 0, margin: 0, padding: 0, borderWidth: 0 })}>
      <legend className={css({ padding: '0 0 5px', fontSize: '14px', fontWeight: 600 })}>
        {props.label}
      </legend>
      <div
        className={css({
          display: 'flex',
          flexWrap: 'wrap',
          gap: '8px 18px',
          maxHeight: '180px',
          overflowY: 'auto',
        })}
      >
        {options.map(({ id, label }) => (
          <label
            key={id}
            className={css({ display: 'flex', gap: '8px', fontSize: '14px', lineHeight: '20px' })}
          >
            <input
              type="checkbox"
              checked={value.includes(id)}
              style={CHECK}
              onChange={(event) =>
                props.onChange(
                  // In the order of the table, whatever the order of the clicks.
                  options
                    .map((option) => option.id)
                    .filter((one) => (one === id ? event.target.checked : value.includes(one)))
                )
              }
            />
            {label}
          </label>
        ))}
      </div>
      {props.help && <Help>{props.help}</Help>}
    </fieldset>
  );
}

/** One of two or three ways, with what each one means. */
export function Ways<T extends string>(props: {
  label: string;
  options: { id: T; label: string; help: string }[];
  value: T;
  onChange: (value: T) => void;
}) {
  const [css] = useStyletron();
  const name = useId();
  return (
    <fieldset className={css({ minWidth: 0, margin: 0, padding: 0, borderWidth: 0 })}>
      <legend className={css({ padding: '0 0 6px', fontSize: '14px', fontWeight: 600 })}>
        {props.label}
      </legend>
      <div className={css({ display: 'grid', gap: '10px' })}>
        {props.options.map((option) => (
          <label
            key={option.id}
            className={css({ display: 'flex', gap: '10px', fontSize: '14px', lineHeight: '20px' })}
          >
            <input
              type="radio"
              name={name}
              checked={option.id === props.value}
              onChange={() => props.onChange(option.id)}
              style={CHECK}
            />
            <span>
              <strong>{option.label}</strong>
              <span className={css({ display: 'block', color: INK.soft })}>{option.help}</span>
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

/** Fields beside each other while there is room. */
export function FieldRow({ children }: { children: ReactNode }) {
  const [css] = useStyletron();
  return (
    <div
      className={css({
        display: 'grid',
        gridTemplateColumns: 'repeat(auto-fit, minmax(230px, 1fr))',
        gap: '18px 22px',
        alignItems: 'start',
      })}
    >
      {children}
    </div>
  );
}

/** Groups of fields, one under the other. */
export function Fields({ children }: { children: ReactNode }) {
  return <div style={{ display: 'grid', gap: 22, minWidth: 0, color: INK.strong }}>{children}</div>;
}

/** Why a form cannot go on. */
export function Wrong({ children }: { children: ReactNode }) {
  return (
    <p role="alert" style={{ margin: 0, fontSize: 14, fontWeight: 600, color: '#8A0031' }}>
      {children}
    </p>
  );
}
