import { useId } from 'react';
import { FormControl } from 'baseui/form-control';
import { Input } from 'baseui/input';
import { Select } from 'baseui/select';

import { MONO } from '../parts';

export type Choice = { id: string; label: string };

/** A labelled list from which exactly one thing is chosen. */
export function ChoiceField(props: {
  label: string;
  caption?: string;
  options: Choice[];
  value: string;
  onChange: (id: string) => void;
}) {
  const id = useId();
  return (
    <div>
      <FormControl label={props.label} caption={props.caption}>
        <Select
          id={id}
          options={props.options}
          value={props.options.filter((option) => option.id === props.value)}
          onChange={({ value }) => props.onChange(String(value[0]?.id ?? ''))}
          clearable={false}
          searchable={props.options.length > 10}
        />
      </FormControl>
    </div>
  );
}

/** A labelled line of text. The problem takes the place of the caption. */
export function TextField(props: {
  label: string;
  caption?: string;
  problem?: string;
  placeholder?: string;
  maxLength?: number;
  isCode?: boolean;
  value: string;
  onChange: (value: string) => void;
}) {
  const id = useId();
  return (
    <div>
      <FormControl label={props.label} caption={props.caption} error={props.problem}>
        <Input
          id={id}
          value={props.value}
          placeholder={props.placeholder}
          maxLength={props.maxLength}
          autoComplete="off"
          onChange={(event) => props.onChange(event.currentTarget.value)}
          overrides={
            props.isCode
              ? { Input: { style: { fontFamily: MONO }, props: { spellCheck: false } } }
              : undefined
          }
        />
      </FormControl>
    </div>
  );
}
