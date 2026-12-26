import { useState } from 'react';
import { FormControl } from 'baseui/form-control';
import { Input } from 'baseui/input';
import { Select } from 'baseui/select';

import { FormDialog } from '../../components/form-dialog';
import { Photo, PictureChoice } from '../../components/picture-choice';
import { KIND_LIST, MAP_KINDS } from './map-kinds';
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
      <PictureChoice
        name="map-kind"
        legend="Kind of map"
        value={kind}
        options={KIND_LIST.map((id) => ({
          id,
          label: MAP_KINDS[id].label,
          answers: MAP_KINDS[id].answers,
          picture: <Photo src={MAP_KINDS[id].picture} />,
        }))}
        onPick={setKind}
      />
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
