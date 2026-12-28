import { useStyletron } from 'baseui';
import { Button } from 'baseui/button';

import { NEXUS_PALETTE } from '../../theme/nexus-theme';
import { Icon } from './icons';

import type { ReactNode } from 'react';
import type { ModelKind, Workspace } from '../types';

/** A button that stays pressed: one of a few that go together. */
export function Pill(props: {
  isOn: boolean;
  isDisabled?: boolean;
  onPress: () => void;
  children: ReactNode;
}) {
  const [css, theme] = useStyletron();
  const { isOn, isDisabled } = props;
  return (
    <button
      type="button"
      aria-pressed={isOn}
      disabled={isDisabled}
      onClick={props.onPress}
      className={css({
        ...theme.typography.LabelMedium,
        minHeight: '44px',
        padding: '0 14px',
        borderRadius: '999px',
        border: `1px solid ${isOn ? NEXUS_PALETTE.teal800 : '#BCD3DA'}`,
        backgroundColor: isOn ? NEXUS_PALETTE.teal800 : NEXUS_PALETTE.white,
        color: isOn ? NEXUS_PALETTE.white : NEXUS_PALETTE.teal800,
        cursor: isDisabled ? 'default' : 'pointer',
        opacity: isDisabled && !isOn ? 0.6 : 1,
        ':focus-visible': { outline: '3px solid #0B5CAD', outlineOffset: '2px' },
      })}
    >
      {props.children}
    </button>
  );
}

const KINDS = [
  { id: 'trees', name: 'Trees (XGBoost)' },
  { id: 'network', name: 'Neural network' },
  { id: 'pytorch', name: 'PyTorch network' },
] as const;

/** What `nexus.yaml` says to train. */
export function KindChoice(props: {
  kind: Workspace['kind'];
  isDisabled: boolean;
  onChoose: (kind: ModelKind) => void;
}) {
  return (
    <div
      role="group"
      aria-label="Kind of model"
      style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}
    >
      {KINDS.map(({ id, name }) => (
        <Pill
          key={id}
          isOn={props.kind === id}
          isDisabled={props.isDisabled}
          onPress={() => props.kind !== id && props.onChoose(id)}
        >
          {name}
        </Pill>
      ))}
    </div>
  );
}

export function TrainButton(props: {
  hasTrained: boolean;
  isStarting: boolean;
  isDisabled: boolean;
  onPress: () => void;
}) {
  return (
    <Button
      kind={props.hasTrained ? 'secondary' : 'primary'}
      startEnhancer={<Icon name="play" />}
      isLoading={props.isStarting}
      disabled={props.isDisabled}
      onClick={props.onPress}
    >
      {props.hasTrained ? 'Train again' : 'Train'}
    </Button>
  );
}

/** A few words in a rounded shape. */
export function Badge({ children }: { children: ReactNode }) {
  return (
    <span
      style={{
        display: 'inline-block',
        padding: '1px 10px',
        borderRadius: 999,
        backgroundColor: '#DCEAFB',
        color: '#0A4C90',
        fontSize: 13,
        lineHeight: '20px',
        fontWeight: 700,
        whiteSpace: 'nowrap',
      }}
    >
      {children}
    </span>
  );
}
