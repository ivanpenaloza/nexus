/** Where map tiles come from. Bring your own tile server by overriding both values. */
export type MapConfig = {
  /** Tile URL template with `{z}`, `{x}` and `{y}` placeholders. */
  tileUrl: string;
  /** Credit shown on the map, as the tile provider requires. May contain links. */
  attribution: string;
  maxZoom: number;
};
