import { useId, useState } from 'react';
import { useStyletron } from 'baseui';

import { INK, LINE, MONO, Segments } from '../parts';
import { asJson, isChanged, problemOf, readJson } from './settings';
import { CHECK, FieldError, INPUT, NARROW, TextButton } from './ui';
import { settingText } from './words';

import type { Field } from '../types';
import type { Group, Typed } from './settings';

type Props = {
  groups: Group[];
  day: string;
  typed: Typed;
  onChange: (typed: Typed, day?: string) => void;
  /** Text that is not valid JSON; undefined when it is. */
  onJsonProblem: (problem: string | undefined) => void;
};

/** The settings of the blocks for one run, as fields or as JSON. */
export function SettingsForm(props: Props) {
  const [css] = useStyletron();
  const [view, setView] = useState<'form' | 'json'>('form');
  const { groups, typed } = props;
  const change = (block: string, name: string, value: unknown) => {
    const values = { ...typed[block], [name]: value };
    if (value === undefined) delete values[name];
    props.onChange({ ...typed, [block]: values });
  };
  return (
    <div className={css({ borderTop: `1px solid ${LINE}`, paddingTop: '14px' })}>
      <div
        className={css({
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '8px 16px',
          paddingBottom: '12px',
        })}
      >
        <div>
          <h3 className={css({ margin: 0, fontSize: '15px', lineHeight: '21px' })}>
            Settings of the blocks
          </h3>
          <span className={css({ fontSize: '14px', color: INK.soft })}>
            For this run only. The pipeline keeps its own.
          </span>
        </div>
        <Segments
          label="How to write the settings"
          options={[
            { id: 'form', label: 'Form' },
            { id: 'json', label: 'JSON' },
          ]}
          value={view}
          onChange={(next) => {
            props.onJsonProblem(undefined);
            setView(next);
          }}
        />
      </div>
      {view === 'json' ? (
        <JsonField {...props} />
      ) : (
        <div
          className={css({
            display: 'grid',
            gridTemplateColumns: 'repeat(3, minmax(0, 1fr))',
            gap: '16px 20px',
            [NARROW]: { gridTemplateColumns: 'minmax(0, 1fr)' },
          })}
        >
          {groups.map((group) => (
            <div key={group.id} role="group" aria-label={group.title}>
              <h4 className={css({ margin: '0 0 8px', fontSize: '14px', lineHeight: '20px' })}>
                {group.title}
              </h4>
              {group.fields.map((field) => (
                <SettingField
                  key={field.name}
                  field={field}
                  typed={typed[group.id]?.[field.name]}
                  onChange={(value) => change(group.id, field.name, value)}
                />
              ))}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function JsonField({ groups, day, typed, onChange, onJsonProblem }: Props) {
  const [css] = useStyletron();
  const id = useId();
  const [text, setText] = useState(() => asJson(day, groups, typed));
  const [problem, setProblem] = useState<string>();
  const handleChange = (next: string) => {
    setText(next);
    const read = readJson(next, groups);
    const found = 'problem' in read ? read.problem : undefined;
    setProblem(found);
    onJsonProblem(found);
    if (!('problem' in read)) onChange(read.typed, read.day);
  };
  return (
    <>
      <textarea
        aria-label="Settings as JSON"
        aria-invalid={Boolean(problem)}
        aria-describedby={id}
        spellCheck={false}
        value={text}
        onChange={(event) => handleChange(event.target.value)}
        className={css({
          ...INPUT,
          display: 'block',
          width: '100%',
          height: '220px',
          padding: '12px 14px',
          fontFamily: MONO,
          fontSize: '13px',
          lineHeight: '19px',
          resize: 'vertical',
        })}
      />
      {problem ? (
        <FieldError id={id}>{problem}</FieldError>
      ) : (
        <span id={id} className={css({ fontSize: '13px', color: INK.soft })}>
          Called conf in Airflow. The form and the JSON are always the same.
        </span>
      )}
    </>
  );
}

function SettingField(props: { field: Field; typed: unknown; onChange: (value: unknown) => void }) {
  const { field, typed, onChange } = props;
  const id = useId();
  const problem = problemOf(field, typed);
  const value = typed === undefined ? field.value : typed;
  return (
    <div style={{ paddingBottom: 10, fontSize: 14, lineHeight: '20px' }}>
      <label htmlFor={id} style={{ display: 'block', paddingBottom: 4, color: INK.soft }}>
        {field.label}
      </label>
      <Control id={id} field={field} value={value} isWrong={Boolean(problem)} onChange={onChange} />
      {field.help && (
        <span style={{ display: 'block', fontSize: 13, color: INK.soft }}>{field.help}</span>
      )}
      {problem && <FieldError id={`${id}-problem`}>{problem}</FieldError>}
      {isChanged(field, typed) && (
        <TextButton
          label={`Put ${field.label} back to ${settingText(field.value, field)}`}
          onClick={() => onChange(undefined)}
        >
          Put back to {settingText(field.value, field)}
        </TextButton>
      )}
    </div>
  );
}

function Control(props: {
  id: string;
  field: Field;
  value: unknown;
  isWrong: boolean;
  onChange: (value: unknown) => void;
}) {
  const [css] = useStyletron();
  const { id, field, value, onChange } = props;
  const described = {
    id,
    'aria-invalid': props.isWrong,
    'aria-describedby': props.isWrong ? `${id}-problem` : undefined,
  };
  if (field.kind === 'choice') {
    return (
      <select
        {...described}
        value={String(value)}
        onChange={(event) =>
          onChange(field.options.find((option) => String(option) === event.target.value))
        }
        className={css({ ...INPUT, width: '100%' })}
      >
        {field.options.map((option) => (
          <option key={option} value={String(option)}>
            {option}
          </option>
        ))}
      </select>
    );
  }
  if (field.kind === 'switch') {
    return (
      <span style={{ display: 'flex', alignItems: 'center', gap: 9, minHeight: 32 }}>
        <input
          {...described}
          type="checkbox"
          checked={value === true}
          onChange={(event) => onChange(event.target.checked)}
          style={CHECK}
        />
        {value === true ? 'Yes' : 'No'}
      </span>
    );
  }
  if (field.kind === 'choices') {
    const chosen: unknown[] = Array.isArray(value) ? value : [];
    return (
      <span id={id} role="group" aria-label={field.label}>
        {field.options.map((option) => (
          <label key={option} style={{ display: 'flex', gap: 9, padding: '3px 0' }}>
            <input
              type="checkbox"
              checked={chosen.includes(option)}
              onChange={(event) =>
                onChange(
                  field.options.filter((one) =>
                    one === option ? event.target.checked : chosen.includes(one)
                  )
                )
              }
              style={CHECK}
            />
            {option}
          </label>
        ))}
      </span>
    );
  }
  const isNumber = field.kind === 'number';
  return (
    <span style={{ display: 'flex', alignItems: 'center', gap: 8, color: INK.soft }}>
      <input
        {...described}
        type="text"
        inputMode={isNumber ? 'decimal' : undefined}
        value={value === null || value === undefined ? '' : String(value)}
        onChange={(event) => onChange(event.target.value)}
        className={css({ ...INPUT, width: isNumber ? '104px' : '100%' })}
      />
      {field.unit}
    </span>
  );
}
