import { EVALUATION_DETAIL_CONFIG } from './detail';
import { EVALUATION_LIST_CONFIG } from './list';

import type { PhaseEntityConfig } from '#core/types/common/studio-types';

export const EVALUATION_ENTITY_CONFIG: PhaseEntityConfig = {
  id: 'evaluations',
  name: 'evaluations',
  service: 'evaluationReport',
  state: 'active',
  views: [EVALUATION_LIST_CONFIG, EVALUATION_DETAIL_CONFIG],
};
