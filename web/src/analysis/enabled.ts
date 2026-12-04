/** Nothing is sent to a provider unless `ANALYSIS_ENABLED` is exactly `true`. */
export const analysisEnabled = (env: Record<string, string | undefined>) =>
  env.ANALYSIS_ENABLED === "true";
