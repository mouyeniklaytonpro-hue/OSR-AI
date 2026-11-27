export interface DatabaseTargetPolicy {
  version: number;
  allowedTargetIds: {
    development: string[];
    destructiveTest: string[];
    destructiveTestAdmin: string[];
    migration: string[];
  };
  blockedTargets: Array<{
    hostSuffix: string;
    database: string;
    username: string;
  }>;
}

export interface DatabaseTarget {
  targetId: string;
  host: string;
  port: string;
  database: string;
  username: string;
  connectionString: string;
  ssl: false | "verify-full";
}

export function getDatabaseTargetId(connectionString: string): string;
export function authorizeDatabaseTarget(options: {
  url: string | undefined;
  variableName: string;
  policy?: DatabaseTargetPolicy;
}): DatabaseTarget;
export function authorizeConfiguredDatabaseTarget(
  variableName: string,
  env?: Record<string, string | undefined>,
  policy?: DatabaseTargetPolicy,
): DatabaseTarget;
export function runWithAuthorizedDatabaseTarget<Result>(
  options: {
    url: string | undefined;
    variableName: string;
    policy?: DatabaseTargetPolicy;
  },
  operation: (target: DatabaseTarget) => Result | Promise<Result>,
): Promise<Result>;
