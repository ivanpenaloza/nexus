import { vi } from 'vitest';

type Handler = (event: Record<string, unknown>) => void;
type Point = { x: number; y: number };

/** Stands for the MapLibre map, which needs a graphics card: it keeps what was put on it. */
export class FakeMap {
  static last: FakeMap;
  handlers = new Map<string, Set<Handler>>();
  sources = new Map<string, GeoJSON.FeatureCollection>();
  layers: string[] = [];
  zoom = 4.5;
  centre = { lng: -102, lat: 24 };
  /** What the next look under the pointer finds. */
  under: { layer: { id: string }; properties: Record<string, unknown> }[] = [];
  doubleClickZoom = { enable: vi.fn(), disable: vi.fn() };
  canvas = document.createElement('canvas');

  constructor() {
    FakeMap.last = this;
    queueMicrotask(() => this.fire('style.load'));
  }
  on(type: string, handler: Handler) {
    this.handlers.set(type, (this.handlers.get(type) ?? new Set()).add(handler));
  }
  once(type: string, handler: Handler) {
    this.on(type, handler);
  }
  off(type: string, handler: Handler) {
    this.handlers.get(type)?.delete(handler);
  }
  fire(type: string, event: Record<string, unknown> = {}) {
    this.handlers.get(type)?.forEach((handler) => handler(event));
  }
  /** A click of the mouse at a place, over the given thing. */
  click(at: [number, number], under: FakeMap['under'] = []) {
    this.under = under;
    const event = { ...this.pointer(at), preventDefault: vi.fn() };
    this.fire('mousemove', event);
    this.fire('click', event);
  }
  drag(from: [number, number], to: [number, number], under: FakeMap['under'] = []) {
    this.under = under;
    this.fire('mousedown', { ...this.pointer(from), preventDefault: vi.fn() });
    this.fire('mousemove', this.pointer(to));
    this.fire('mouseup', this.pointer(to));
  }
  pointer([lng, lat]: [number, number]) {
    return { lngLat: { lng, lat }, point: this.project([lng, lat]) };
  }
  project([lng, lat]: [number, number]): Point {
    return { x: (lng + 120) * 40, y: (40 - lat) * 40 };
  }
  /** The camera arrives at once. */
  look(lng: number, lat: number, zoom: number) {
    this.centre = { lng, lat };
    this.zoom = zoom;
    this.fire('moveend');
  }
  fitBounds([west, south, east, north]: [number, number, number, number]) {
    const zoom = Math.log2(360 / Math.max(east - west, north - south)) + 1;
    this.look((west + east) / 2, (south + north) / 2, zoom);
  }
  flyTo({ center, zoom }: { center: [number, number]; zoom: number }) {
    this.look(center[0], center[1], zoom);
  }
  easeTo({ zoom = this.zoom }: { zoom?: number }) {
    this.look(this.centre.lng, this.centre.lat, zoom);
  }
  cameraForBounds() {
    return { zoom: 4.5 };
  }
  addSource(id: string, source: { data: GeoJSON.FeatureCollection }) {
    this.sources.set(id, source.data);
  }
  getSource(id: string) {
    return this.sources.has(id)
      ? { setData: (data: GeoJSON.FeatureCollection) => this.sources.set(id, data) }
      : undefined;
  }
  addLayer({ id }: { id: string }) {
    this.layers.push(id);
  }
  getLayer(id: string) {
    return this.layers.includes(id) ? { id } : undefined;
  }
  queryRenderedFeatures(_: Point, { layers }: { layers: string[] }) {
    return this.under.filter((f) => layers.includes(f.layer.id));
  }
  getStyle = () => ({ layers: [] });
  getCenter = () => this.centre;
  getZoom = () => this.zoom;
  getBounds = () => ({
    toArray: () => [
      [this.centre.lng - 0.1, this.centre.lat - 0.1],
      [this.centre.lng + 0.1, this.centre.lat + 0.1],
    ],
  });
  getBearing = () => 0;
  getPitch = () => 0;
  setBearing = vi.fn();
  setPitch = vi.fn();
  getCanvas = () => this.canvas;
  getContainer = () => ({ clientWidth: 1200, clientHeight: 700 });
  /** The tests look at the middle of the free part of the map. */
  unproject = () => this.centre;
  addControl = vi.fn();
  addImage = vi.fn();
  removeLayer = vi.fn();
  removeSource = vi.fn();
  remove = vi.fn();
}
