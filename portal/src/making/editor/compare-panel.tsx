import { EmptyState } from '../../components/layout';
import { AucBars, ChosenCurves, ChosenSettings } from '../trainings/compare-parts';
import { TrainingsTable } from '../trainings/table';

import type { Chosen } from '../trainings/chosen';
import type { Trainings } from '../types';

const MOST_ROWS = 12;

/** Trainings beside each other, without leaving the code. */
export function ComparePanel(props: {
  project: string;
  model: string;
  found: Trainings;
  chosen: Chosen;
}) {
  const { found, chosen } = props;
  if (!found.trainings.length) {
    return (
      <EmptyState title="Nothing to compare yet">
        Each training appears here with its results on validation data.
      </EmptyState>
    );
  }
  return (
    <>
      <TrainingsTable
        isSmall
        trainings={found.trainings.slice(0, MOST_ROWS)}
        settings={[]}
        chosen={chosen}
      />
      {chosen.trainings.length > 0 && (
        <>
          <ChosenCurves project={props.project} model={props.model} trainings={chosen.trainings} />
          <AucBars trainings={chosen.trainings} />
          <ChosenSettings trainings={chosen.trainings} />
        </>
      )}
    </>
  );
}
