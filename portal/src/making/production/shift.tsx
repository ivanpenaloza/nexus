import { useState } from 'react';
import { useStyletron } from 'baseui';
import { Button } from 'baseui/button';

import { formatCount, formatPeriod } from '../../components/format';
import { Loaded } from '../../components/layout';
import { Mark } from '../../pipelines/marks';
import { INK, MONO, Segments } from '../../pipelines/parts';
import { SERIES } from '../../theme/chart-colors';
import { useProduction } from '../hooks';
import { Box, LIMIT_COLOR, Note } from './bits';

import type { FeatureShift, Production } from '../types';

const MOST_AT_FIRST = 12;
const MOST_VERSIONS = 4;

/** How different the customers of today are from those that a version learned from. */
export function Shift(props: { project: string; model: string; production: Production }) {
  const { live, versions } = props.production;
  const [chosen, setChosen] = useState<number>();
  const numbers = versions.map(({ version }) => version);
  const version = chosen !== undefined && numbers.includes(chosen) ? chosen : (live ?? numbers[0]);
  // The one in production comes with the page; only the others are asked for.
  const answer = useProduction(props.project, props.model, version === live ? undefined : version);
  const options = numbers.filter((one, index) => index < MOST_VERSIONS || one === live);
  return (
    <Box title="Change of each feature since the training">
      {options.length > 1 && (
        <div>
          <Segments
            label="Version"
            options={options.map((one) => ({ id: String(one), label: `Version ${one}` }))}
            value={String(version)}
            onChange={(one) => setChosen(Number(one))}
          />
        </div>
      )}
      <Loaded query={answer}>
        {({ shift, no_shift: why }) =>
          shift ? (
            <Changes key={version} shift={shift} />
          ) : (
            <Note>{why ?? 'Nobody has compared the features of this version yet.'}</Note>
          )
        }
      </Loaded>
    </Box>
  );
}

function Changes({ shift }: { shift: FeatureShift }) {
  const [css] = useStyletron();
  const [showsAll, setShowsAll] = useState(false);
  const { limit, features } = shift;
  const longest = Math.max(limit * 1.2, ...features.map((feature) => feature.shift));
  const shown = showsAll ? features : features.slice(0, MOST_AT_FIRST);
  return (
    <>
      <ul
        aria-label="Change of each feature"
        className={css({ display: 'grid', gap: '7px', margin: 0, padding: 0, listStyle: 'none' })}
      >
        {shown.map(({ name, shift: value }) => (
          <li key={name} className={css({ display: 'flex', alignItems: 'center', gap: '12px' })}>
            <span
              className={css({
                flex: '0 1 158px',
                minWidth: '96px',
                overflowWrap: 'anywhere',
                fontFamily: MONO,
                fontSize: '13px',
                lineHeight: '18px',
              })}
            >
              {name}
            </span>
            <span
              aria-hidden
              className={css({
                position: 'relative',
                flex: '1 1 0',
                height: '14px',
                borderRadius: '4px',
                backgroundColor: '#EDF4F6',
              })}
            >
              <span
                style={{ width: `${Math.max(0.6, (value / longest) * 100)}%` }}
                className={css({
                  display: 'block',
                  height: '14px',
                  borderRadius: '4px',
                  backgroundColor: SERIES[0],
                })}
              />
              <span
                style={{ left: `${(limit / longest) * 100}%` }}
                className={css({
                  position: 'absolute',
                  top: '-4px',
                  bottom: '-4px',
                  width: '2px',
                  backgroundColor: LIMIT_COLOR,
                })}
              />
            </span>
            <span className={css({ width: '16px' })}>
              {value >= limit && <Mark name="warning" label="Look at this feature" />}
            </span>
            <span
              className={css({
                width: '44px',
                textAlign: 'right',
                fontVariantNumeric: 'tabular-nums',
                fontWeight: value >= limit ? 700 : 400,
              })}
            >
              {value.toFixed(3)}
            </span>
          </li>
        ))}
      </ul>
      {features.length > shown.length && (
        <div>
          <Button kind="tertiary" size="compact" onClick={() => setShowsAll(true)}>
            Show all {features.length} features
          </Button>
        </div>
      )}
      <span
        className={css({
          display: 'flex',
          alignItems: 'center',
          gap: '6px',
          fontSize: '14px',
          color: INK.soft,
        })}
      >
        <span
          aria-hidden
          className={css({
            width: '16px',
            height: '4px',
            borderRadius: '2px',
            backgroundColor: LIMIT_COLOR,
          })}
        />
        From {limit.toFixed(3)} on, look at the feature
      </span>
      <Note>
        Training data: {formatCount(shift.trained_rows)} records of{' '}
        {formatPeriod(...shift.trained_days)}. New data: {formatCount(shift.new_rows)} records of{' '}
        {formatPeriod(shift.new_day, shift.new_day)}.
      </Note>
    </>
  );
}
