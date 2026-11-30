export interface IChargeSummary {
  chargeId: string;
  startTime?: string;
  startDate?: string;
  energy?: string;
  duration?: number;
  batteryEnergy?: string;
  chargeType?: string;
}

export interface IParsedChargePage {
  records: IChargeSummary[];
  /** Next YYYYMM cursor. Null ends the walk. */
  nextCursor: string | null;
}

export interface IChargeBounds {
  beginYear?: string;
  endYear?: string;
  beginMonth?: string;
  endMonth?: string;
}

export interface IChargeSpan {
  from: string;
  to: string;
  startCursor: string;
  stopBefore: string;
  months: string[];
}

export interface IChargeRunReport {
  collectedAt: string;
  listPages: number;
  recordCount: number;
  missingCount: number;
  errorCount: number;
  earliest?: string;
  latest?: string;
  errors: Array<{ stage: string; code: string }>;
}
