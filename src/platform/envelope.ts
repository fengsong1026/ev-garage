export interface IApiEnvelope<TData> {
  code: number;
  message?: string;
  data: TData;
}
