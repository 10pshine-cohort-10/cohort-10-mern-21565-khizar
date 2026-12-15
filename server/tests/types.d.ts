export type Scenario = 'signal' | 'exception' | 'rejection';

export interface LogRecord {
  level: number;
  event?: string;
  route?: string;
  responseTime?: number;
  res?: { statusCode: number };
  err?: { type: string };
  password?: string;
}

export interface ScenarioResult {
  code: number | null;
  output: string;
  errors: string;
  records: LogRecord[];
}

export type TestResponse<Body> = Omit<import('supertest').Response, 'body'> & {
  body: Body;
};
