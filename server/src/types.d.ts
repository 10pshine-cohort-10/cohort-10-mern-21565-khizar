import type { ErrorCode } from './errors/app-error.js';
import 'pino-http';

declare module 'express-session' {
  interface SessionData {
    userId?: string;
  }
}

export type PublicUser = Awaited<
  ReturnType<
    ReturnType<
      typeof import('./repositories/users.js').createUserRepository
    >['create']
  >
>;

declare global {
  namespace Express {
    interface Locals {
      user?: PublicUser;
      noteRequest?: {
        ownerId: string;
        id?: string;
        query: { page?: number; pageSize?: number };
        input: { title?: string; contentHtml?: string };
      };
      errorCode?: ErrorCode;
    }
  }
}

export interface ErrorResponse {
  error: {
    code: ErrorCode;
    message: string;
    requestId: import('pino-http').ReqId;
    fields?: { field: string; message: string }[];
  };
}

export interface CompletionRecord {
  res: import('express').Response;
  responseTime: number;
  err?: Error;
}
