import { useState } from 'react';
import { useStyletron } from 'baseui';
import { FormControl } from 'baseui/form-control';
import { Input } from 'baseui/input';
import { Select } from 'baseui/select';

import { FormDialog } from '../../components/form-dialog';
import { KIND_LIST, MAP_KINDS } from './map-kinds';
import { CHOSEN_COLOR } from './marks';
import { STATE_CODES, STATE_NAMES } from './states';

import type { MapKind, Tool } from '../../api/types';

export type MapChoice = Pick<Tool, 'kind' | 'name' | 'settings'>;

const WHOLE_COUNTRY = { id: '', label: 'The whole country' };
const PLACES = [
  WHOLE_COUNTRY,
  ...STATE_CODES.map((code) => ({ id: code, label: STATE_NAMES[code] })),
];

/** Choosing a kind of map by its picture, to add one or to change the one that is open. */
export function MapDialog(props: {
  tool?: Tool;
  isSaving: boolean;
  error: unknown;
  onSave: (choice: MapChoice) => void;
  onClose: () => void;
}) {
  const [css, theme] = useStyletron();
  const { tool } = props;
  const [kind, setKind] = useState<MapKind>(tool?.kind ?? 'street_map');
  const [typedName, setName] = useState(tool?.name);
  const [state, setState] = useState(tool?.settings.state ?? '');
  // The name follows the kind until someone writes their own.
  const name = typedName ?? MAP_KINDS[kind].label;

  return (
    <FormDialog
      title={tool ? 'Change this map' : 'Add a map'}
      submitLabel={tool ? 'Save' : 'Add map'}
      isWide
      isSaving={props.isSaving}
      error={props.error}
      canSubmit={Boolean(name.trim())}
      onSubmit={() =>
        props.onSave({
          kind,
          name: name.trim(),
          settings: { areas: tool?.settings.areas ?? [], ...(state ? { state } : {}) },
        })
      }
      onClose={props.onClose}
    >
      <fieldset className={css({ margin: '0 0 20px', padding: 0, borderWidth: 0 })}>
        <legend className={css({ ...theme.typography.LabelMedium, marginBottom: '10px' })}>
          Kind of map
        </legend>
        <div
          className={css({
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))',
            gap: '14px',
          })}
        >
          {KIND_LIST.map((id) => {
            const { label, answers, picture } = MAP_KINDS[id];
            const isOn = id === kind;
            return (
              <label
                key={id}
                className={css({
                  position: 'relative',
                  display: 'block',
                  overflow: 'hidden',
                  borderRadius: '14px',
                  cursor: 'pointer',
                  backgroundColor: theme.colors.backgroundPrimary,
                  boxShadow: `0 0 0 ${isOn ? `3px ${CHOSEN_COLOR}` : '1px #BCD2D9'}`,
                  ':hover': { boxShadow: `0 0 0 ${isOn ? '3px' : '2px'} ${CHOSEN_COLOR}` },
                  ':focus-within': { outline: `3px solid ${CHOSEN_COLOR}`, outlineOffset: '4px' },
                })}
              >
                <input
                  type="radio"
                  name="map-kind"
                  value={id}
                  checked={isOn}
                  aria-label={label}
                  aria-describedby={`map-kind-${id}`}
                  onChange={() => setKind(id)}
                  className={css({ position: 'absolute', opacity: 0 })}
                />
                <img
                  src={picture}
                  alt=""
                  width="480"
                  height="270"
                  className={css({ display: 'block', width: '100%', height: 'auto' })}
                />
                <span className={css({ display: 'block', padding: '12px 14px 14px' })}>
                  <span className={css({ ...theme.typography.LabelMedium, fontWeight: 700 })}>
                    {label}
                  </span>
                  <span
                    id={`map-kind-${id}`}
                    className={css({
                      display: 'block',
                      marginTop: '2px',
                      fontSize: '14px',
                      lineHeight: '20px',
                      color: '#3D5C65',
                    })}
                  >
                    {answers}
                  </span>
                </span>
              </label>
            );
          })}
        </div>
      </fieldset>
      <FormControl label="Name">
        <Input
          id="map-name"
          value={name}
          maxLength={80}
          onChange={(event) => setName(event.currentTarget.value)}
        />
      </FormControl>
      {kind !== 'country_map' && (
        <FormControl label="Where it opens">
          <Select
            id="map-place"
            options={PLACES}
            value={PLACES.filter((p) => p.id === state)}
            onChange={({ value }) => setState(String(value[0]?.id ?? ''))}
            clearable={false}
          />
        </FormControl>
      )}
    </FormDialog>
  );
}
