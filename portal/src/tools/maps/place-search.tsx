import { useMemo, useState } from 'react';
import { useStyletron } from 'baseui';
import { Input } from 'baseui/input';

import { useMunicipalityNames } from '../../api/hooks';
import { CHOSEN_FILL } from './marks';
import { STATE_CODES, STATE_NAMES } from './states';

import type { KeyboardEvent } from 'react';

const MOST = 8;
const plain = (text: string) =>
  text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();

/** Finds a state or a municipality by its name, with or without accents. */
export function PlaceSearch(props: {
  /** Records of a state: many places share a name, and the busiest is the likeliest. */
  recordsOf: (state: string) => number;
  onPick: (code: string) => void;
}) {
  const { recordsOf, onPick } = props;
  const [css, theme] = useStyletron();
  const names = useMunicipalityNames();
  const [text, setText] = useState('');
  const [active, setActive] = useState(0);

  const places = useMemo(
    () => [
      ...STATE_CODES.map((code) => ({ code, name: STATE_NAMES[code], where: 'State' })),
      ...Object.entries(names.data ?? {}).map(([code, name]) => ({
        code,
        name,
        where: STATE_NAMES[code.slice(0, 2)],
      })),
    ],
    [names.data]
  );
  const wanted = plain(text.trim());
  const found = useMemo(() => {
    if (wanted.length < 2) return [];
    // The same name first, then the ones that start with it.
    const fitOf = (name: string) =>
      plain(name) === wanted ? 2 : Number(plain(name).startsWith(wanted));
    const recordsAt = (code: string) => recordsOf(code.slice(0, 2));
    return places
      .filter(({ name }) => plain(name).includes(wanted))
      .sort((a, b) => fitOf(b.name) - fitOf(a.name) || recordsAt(b.code) - recordsAt(a.code))
      .slice(0, MOST);
  }, [places, wanted, recordsOf]);

  const pick = (code: string) => {
    setText('');
    onPick(code);
  };
  const handleKey = (event: KeyboardEvent) => {
    if (!found.length) return;
    if (event.key === 'ArrowDown') setActive((active + 1) % found.length);
    else if (event.key === 'ArrowUp') setActive((active + found.length - 1) % found.length);
    else if (event.key === 'Enter') pick(found[active].code);
    else if (event.key === 'Escape') setText('');
    else return;
    event.preventDefault();
  };

  return (
    <div className={css({ position: 'relative' })}>
      <Input
        id="map-search"
        size="compact"
        value={text}
        onChange={(event) => {
          setText(event.currentTarget.value);
          setActive(0);
        }}
        onKeyDown={handleKey}
        placeholder="Find a state or municipality"
        autoComplete="off"
        overrides={{
          Input: {
            props: {
              role: 'combobox',
              'aria-label': 'Find a state or municipality',
              'aria-expanded': found.length > 0,
              'aria-controls': 'map-search-list',
              'aria-activedescendant': found.length ? `map-search-${active}` : undefined,
            },
          },
        }}
      />
      {wanted.length > 1 && (
        <ul
          id="map-search-list"
          role="listbox"
          aria-label="Places found"
          className={css({
            position: 'absolute',
            zIndex: 3,
            left: 0,
            right: 0,
            top: '100%',
            margin: '4px 0 0',
            padding: '4px',
            listStyle: 'none',
            borderRadius: '12px',
            backgroundColor: theme.colors.backgroundPrimary,
            boxShadow: '0 0 0 1px #BCD2D9, 0 10px 24px rgba(0, 55, 70, .2)',
          })}
        >
          {found.map((place, i) => (
            <li
              key={place.code}
              id={`map-search-${i}`}
              role="option"
              aria-selected={i === active}
              onMouseEnter={() => setActive(i)}
              onMouseDown={(event) => {
                event.preventDefault(); // the field keeps the focus until the place is chosen
                pick(place.code);
              }}
              className={css({
                display: 'flex',
                justifyContent: 'space-between',
                gap: '12px',
                padding: '9px 10px',
                borderRadius: '8px',
                fontSize: '14px',
                cursor: 'pointer',
                backgroundColor: i === active ? CHOSEN_FILL : 'transparent',
              })}
            >
              <strong>{place.name}</strong>
              <span className={css({ color: '#3D5C65' })}>{place.where}</span>
            </li>
          ))}
          {!found.length && (
            <li className={css({ padding: '9px 10px', fontSize: '14px' })}>
              {names.isPending ? 'Looking…' : 'No state or municipality has that name.'}
            </li>
          )}
        </ul>
      )}
    </div>
  );
}
