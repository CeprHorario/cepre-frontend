const ACTIONS: Record<string, string> = {
  CREATED: 'Incidencia registrada', RESOLVED: 'Incidencia resuelta', OPEN: 'Incidencia reabierta',
  EMERGENCY_ADDED: 'Se agregó otro reemplazo de emergencia', EMERGENCY_REVOKED: 'Reemplazo de emergencia revocado',
  NO_TEACHER_ADDED: 'Se agregó otro bloque sin docente', NO_TEACHER_CORRECTED: 'El parte ya no figura sin docente',
  OBSERVATIONS_CLEARED: 'Observaciones retiradas del parte',
};
/** Un código sin traducción se muestra tal cual: el historial nunca oculta un evento. */
export const incidenceEventLabel = (action: string) => ACTIONS[action] ?? action;
