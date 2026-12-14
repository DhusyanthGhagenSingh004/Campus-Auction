const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Validate whether a value is a UUID string. */
export function isValidUuid(value) {
  return typeof value === 'string' && UUID_RE.test(value);
}
