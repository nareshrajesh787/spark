// A smoke test of the platform: a durable run that reaches the acoustic service.
import { FatalError } from "workflow";

export async function pingWorkflow(origin: string) {
  "use workflow";
  const startedAt = await recordStart();
  const praatVersion = await checkAcoustic(origin);
  return { startedAt, praatVersion };
}

async function recordStart() {
  "use step";
  return new Date().toISOString();
}

async function checkAcoustic(origin: string): Promise<string> {
  "use step";
  // The service binding (see `vercel.json`) stays inside the deployment, so
  // Deployment Protection doesn't turn it away. Outside Vercel there is none.
  const base = process.env.ACOUSTIC_URL || origin;
  const response = await fetch(new URL("/acoustic/health/parselmouth", base));
  if (!response.ok) {
    const message = `The acoustic service answered ${response.status}`;
    // Retrying won't change a refusal.
    if (response.status < 500) throw new FatalError(message);
    throw new Error(message);
  }
  const { praat_version } = (await response.json()) as {
    praat_version: string;
  };
  return praat_version;
}
