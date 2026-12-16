/** Current time as an ISO 8601 string (the format every record date uses). */
export function nowIso(): string {
  return new Date().toISOString();
}
