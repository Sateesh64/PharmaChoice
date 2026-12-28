export interface ApiMeta {
  requestId: string;
  nextCursor?: string | null;
}

export interface ApiSuccess<T> {
  success: true;
  data: T;
  meta: ApiMeta;
}

export interface FieldProblem {
  field: string;
  message: string;
}

export interface ApiFailure {
  success: false;
  error: { code: string; message: string; fields?: FieldProblem[] };
  meta: ApiMeta;
}

export type CheckResult = 'up' | 'down';

export interface Health {
  status: 'ok' | 'degraded';
  checks: { database: CheckResult; redis: CheckResult };
}
