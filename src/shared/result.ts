/**
 * Result type — a functional alternative to try/catch.
 *
 * Encapsulates either a success value or a failure error, forcing callers
 * to explicitly handle both cases. Used throughout the application layer
 * to avoid unhandled exceptions.
 */

export type Result<T, E = Error> = Success<T> | Failure<E>;

export interface Success<T> {
  readonly ok: true;
  readonly value: T;
}

export interface Failure<E> {
  readonly ok: false;
  readonly error: E;
}

/** Create a success result */
export function ok<T>(value: T): Success<T> {
  return { ok: true, value };
}

/** Create a failure result */
export function fail<E>(error: E): Failure<E> {
  return { ok: false, error };
}
