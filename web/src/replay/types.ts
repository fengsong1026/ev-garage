export interface ITrackSample {
  t: number;
  lng: number;
  lat: number;
}

export interface ITripInput {
  tripId: string;
  startMs: number;
  endMs: number;
  mileageKm?: number;
  durationSec?: number;
  startLocation?: string;
  endLocation?: string;
  points: ITrackSample[];
}

export interface ICatalogResponse {
  ok: boolean;
  reason?: string;
  trips: ITripInput[];
}

export interface ITripDetail {
  avgSpeed?: number;
  maxSpeed?: number;
  tripEnergyConsumption?: number;
  totalPowerConsumption?: number;
}

export interface IModelInfo {
  url: string;
  label: string;
}

export interface IModelsResponse {
  models: IModelInfo[];
}

export interface ILngLatBounds {
  west: number;
  south: number;
  east: number;
  north: number;
}

/**
 * `raw` leaves the exported coordinates untouched.
 * `gcj-to-wgs` treats them as GCJ-02 and converts them for the WGS-84 basemap.
 * `wgs-to-gcj` treats them as WGS-84 and converts them for AMap's GCJ-02 tiles (kept for the optional AMap scene).
 */
export type TCoordMode = 'raw' | 'gcj-to-wgs' | 'wgs-to-gcj';
export type TBasemap = 'online' | 'local';
export type TFollowMode = 'chase' | 'north' | 'top' | 'free';
export type TDayPhase = 'night' | 'twilight' | 'day';
export type TPlaybackPhase = 'driving' | 'gap-hole' | 'parked' | 'done';
export type TSegmentKind = 'drive' | 'hole' | 'park';
export type TIndicator = -1 | 0 | 1;
