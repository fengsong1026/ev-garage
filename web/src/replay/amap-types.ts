/** Minimal AMap JS API 2.0 surface used by the replay page. */

export interface IAmapPixel {
  getX(): number;
  getY(): number;
}

export interface IAmapLngLat {
  getLng(): number;
  getLat(): number;
}

export type TAmapPosition = [number, number] | IAmapLngLat;

export interface IAmapMapOptions {
  viewMode?: '2D' | '3D';
  mapStyle?: string;
  center?: TAmapPosition;
  zoom?: number;
  pitch?: number;
  rotation?: number;
  features?: string[];
  showLabel?: boolean;
  resizeEnable?: boolean;
  zooms?: [number, number];
}

export interface IAmapMap {
  on(event: string, handler: (...args: unknown[]) => void): void;
  off(event: string, handler: (...args: unknown[]) => void): void;
  destroy(): void;
  setZoomAndCenter(zoom: number, center: TAmapPosition, immediately?: boolean, duration?: number): void;
  setCenter(center: TAmapPosition, immediately?: boolean, duration?: number): void;
  setPitch(pitch: number, immediately?: boolean, duration?: number): void;
  setRotation(rotation: number, immediately?: boolean, duration?: number): void;
  getZoom(): number;
  getPitch(): number;
  getRotation(): number;
  getCenter(): IAmapLngLat;
  lngLatToContainer(lnglat: TAmapPosition): IAmapPixel;
  add(overlay: unknown): void;
  remove(overlay: unknown): void;
  resize?(): void;
}

export interface IAmapMapCtor {
  new (container: HTMLElement, options?: IAmapMapOptions): IAmapMap;
}

export interface IAmapPolylineOptions {
  path: Array<[number, number]>;
  strokeColor?: string;
  strokeWeight?: number;
  strokeOpacity?: number;
  strokeStyle?: 'solid' | 'dashed';
  lineJoin?: 'round' | 'bevel' | 'miter';
  lineCap?: 'round' | 'butt' | 'square';
  zIndex?: number;
  bubble?: boolean;
  showDir?: boolean;
}

export interface IAmapPolyline {
  setPath(path: Array<[number, number]>): void;
  show(): void;
  hide(): void;
  setOptions?(options: Partial<IAmapPolylineOptions>): void;
}

export interface IAmapPolylineCtor {
  new (options: IAmapPolylineOptions): IAmapPolyline;
}

export interface IAmapCircleMarkerOptions {
  center: TAmapPosition;
  radius: number;
  fillColor?: string;
  fillOpacity?: number;
  stroke?: boolean;
  strokeColor?: string;
  strokeWeight?: number;
  zIndex?: number;
  bubble?: boolean;
}

export interface IAmapCircleMarker {
  setCenter(center: TAmapPosition): void;
  show(): void;
  hide(): void;
}

export interface IAmapCircleMarkerCtor {
  new (options: IAmapCircleMarkerOptions): IAmapCircleMarker;
}

export interface IAmapDrivingStep {
  path?: Array<TAmapPosition>;
}

export interface IAmapDrivingRoute {
  steps?: IAmapDrivingStep[];
}

export interface IAmapDrivingResult {
  routes?: IAmapDrivingRoute[];
}

export interface IAmapDrivingOptions {
  policy?: number;
  map?: IAmapMap;
  panel?: unknown;
  showTraffic?: boolean;
  hideMarkers?: boolean;
  autoFitView?: boolean;
  isOutline?: boolean;
  outlineColor?: string;
}

export type TAmapDrivingStatus = 'complete' | 'no_data' | 'error';

export interface IAmapDrivingSearchOptions {
  waypoints?: TAmapPosition[];
  policy?: number;
  extensions?: string;
}

export interface IAmapDriving {
  search(
    origin: TAmapPosition,
    destination: TAmapPosition,
    options: IAmapDrivingSearchOptions,
    callback: (status: TAmapDrivingStatus, result: IAmapDrivingResult | string) => void,
  ): void;
}

export interface IAmapDrivingCtor {
  new (options?: IAmapDrivingOptions): IAmapDriving;
}

export interface IAmapNamespace {
  Map: IAmapMapCtor;
  Polyline: IAmapPolylineCtor;
  CircleMarker: IAmapCircleMarkerCtor;
  Driving: IAmapDrivingCtor;
  plugin(plugins: string | string[], callback: () => void): void;
  LngLat?: new (lng: number, lat: number) => IAmapLngLat;
}

declare global {
  interface Window {
    AMap?: IAmapNamespace;
    _AMapSecurityConfig?: { securityJsCode?: string };
  }
}
