import type { Context } from 'hono';
import type { UserRow } from '../infrastructure/db/schema';
import type { SessionPayload } from '../infrastructure/auth/session';

export interface AppVariables {
  requestId: string;
  user: UserRow;
  session: SessionPayload;
}

export type AppEnv = {
  Bindings: Env;
  Variables: AppVariables;
};

export type AppContext = Context<AppEnv>;
