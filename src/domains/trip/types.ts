export interface ITripSummary {
  tripId: string;
  tripStartTime?: number;
  tripEndTime?: number;
  drivingMileage?: number;
  drivingDuration?: number;
  startLocation?: string;
  endLocation?: string;
}

export interface ITimelineItem {
  tripId: string;
}

export interface IDayGroup {
  dayStr: string;
  timeLineList?: ITimelineItem[];
  carTripList?: ITripSummary[];
}

export interface ITrackPoint {
  times: string;
  longitude: number;
  latitude: number;
}

export interface ITrackData {
  locationTrack?: ITrackPoint[];
}

export interface IMonthListing {
  year?: string;
  months?: string[];
}

export interface IMonthsData {
  list?: IMonthListing[];
}

export interface ITripSpan {
  from: string;
  to: string;
  months: string[];
}

export interface ITripRunReport {
  collectedAt: string;
  listPages: number;
  recordCount: number;
  missingCount: number;
  errorCount: number;
  earliest?: string;
  latest?: string;
  errors: Array<{ stage: string; code: string }>;
}
