import { lazy } from 'react';

import areaPicture from './pictures/area-map.webp';
import columnPicture from './pictures/column-map.webp';
import countryPicture from './pictures/country-map.webp';
import streetPicture from './pictures/street-map.webp';

import type { ComponentType, LazyExoticComponent } from 'react';
import type { MapKind, Project, Tool } from '../../api/types';
import type { MapView } from './use-map-view';

export type MapProps = { project: Project; tool: Tool; view: MapView };

export type MapKindInfo = {
  label: string;
  /** What people use it for, in the list of maps to choose from. */
  answers: string;
  picture: string;
  /** It compares the prediction with what happened, so there is no KPI to choose. */
  isWithoutKpi?: boolean;
  /** Loaded when it is opened: the street maps bring a large library. */
  Component: LazyExoticComponent<ComponentType<MapProps>>;
};

/**
 * Every kind of map that a project can add. A new one needs its component, a picture and a
 * line here, and its name in ToolKind (api/nexus_api/schemas.py).
 */
export const MAP_KINDS: Record<MapKind, MapKindInfo> = {
  country_map: {
    label: 'Country map',
    answers: 'Compare the 32 states at a glance, beside a table in order.',
    picture: countryPicture,
    Component: lazy(() => import('./country/country-map')),
  },
  street_map: {
    label: 'Country to street',
    answers: 'Start at the country and come closer: states, municipalities, streets and records.',
    picture: streetPicture,
    Component: lazy(() => import('./street-map')),
  },
  area_map: {
    label: 'Your own areas',
    answers: 'Join states or draw on the streets, and compare the KPIs of each area.',
    picture: areaPicture,
    Component: lazy(() => import('./area-map')),
  },
  column_map: {
    label: '3D columns',
    answers: 'See where more happened than the model predicted. Taller means more.',
    picture: columnPicture,
    isWithoutKpi: true,
    Component: lazy(() => import('./column-map')),
  },
};
// cast: Object.keys widens to string[]; the keys are exactly the kinds
export const KIND_LIST = Object.keys(MAP_KINDS) as MapKind[];
