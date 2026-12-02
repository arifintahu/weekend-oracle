export interface Score {
  error: number; // implied - real
  absError: number;
  directionHit: boolean | null; // null when |real| <= threshold
}

export function scoreForecast(implied: number, real: number, directionThreshold = 0.01): Score {
  const error = implied - real;
  return {
    error,
    absError: Math.abs(error),
    directionHit: Math.abs(real) > directionThreshold ? implied > 0 === real > 0 : null,
  };
}
