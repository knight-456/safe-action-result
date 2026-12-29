export type {
  ActionError,
  ActionErrorCode,
  ActionFailure,
  ActionResult,
  ActionSuccess,
  ConstraintOverride,
  ErrorMapperOptions,
  FieldErrors,
  FieldMappingOptions,
  StandardErrorCode,
} from "./types.js";

export {
  DEFAULT_ERROR_CODE,
  DEFAULT_ERROR_MESSAGE,
  ERROR_STATUS_CODES,
  resolveStatusCode,
} from "./codes.js";

export {
  err,
  errFrom,
  firstFieldError,
  flatMap,
  isErr,
  isOk,
  map,
  mapError,
  mergeFieldErrors,
  ok,
  tryCatch,
  tryCatchAsync,
  unwrap,
  unwrapOr,
} from "./result.js";

export {
  ActionException,
  isAppErrorLike,
  mapAppErrorLike,
  type AppErrorLike,
} from "./errors.js";

export {
  isZodError,
  mapZodError,
  parseWithResult,
  parseWithResultAsync,
  type MapZodErrorOptions,
  type ZodErrorLike,
  type ZodIssueLike,
  type ZodSchemaLike,
} from "./zod.js";

export {
  isPrismaInitializationError,
  isPrismaKnownRequestError,
  isPrismaValidationError,
  mapPrismaError,
  PRISMA_ERROR_MAP,
  type PrismaErrorDefinition,
  type PrismaKnownRequestErrorLike,
} from "./prisma.js";

export {
  extractPgError,
  isPostgresError,
  mapPostgresError,
  parsePgKeyColumns,
  POSTGRES_ERROR_MAP,
  type PostgresErrorDefinition,
  type PostgresErrorLike,
} from "./postgres.js";

export { createErrorMapper, fromError } from "./mapper.js";
