/**
 * La sesión solo termina cuando el servidor responde 401 (token vencido, revocado o cuenta inactiva).
 * Un 5xx, un timeout o un corte de red con el servidor cargado no cierran la sesión: se reintenta
 * y se conserva el usuario y el trabajo en curso (por ejemplo, el borrador de un parte).
 */
export function sessionEnded(error: unknown): boolean {
  return (error as { response?: { status?: number } } | null)?.response?.status === 401;
}

export const SESSION_RETRIES = 3;

/** Reintentos de /auth/user-info: nunca ante 401; hasta SESSION_RETRIES ante fallos de conexión o servidor. */
export function retrySessionCheck(failures: number, error: unknown): boolean {
  return !sessionEnded(error) && failures < SESSION_RETRIES;
}

/** Espera creciente entre reintentos (1 s, 2 s, 4 s… hasta 10 s) para no sumar carga al servidor. */
export function sessionRetryDelay(attempt: number): number {
  return Math.min(1000 * 2 ** attempt, 10_000);
}
