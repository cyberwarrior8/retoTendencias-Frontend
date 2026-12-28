export function sessionPolicy(dev: boolean, mode: string, configured?: string) {
  const rehearsal = dev || mode === "ensayo";
  return {
    renewAccess: configured === undefined ? rehearsal : configured === "true",
    idleTimeout: (rehearsal ? 4 * 60 : 15) * 60_000,
  };
}

export const currentSessionPolicy = sessionPolicy(
  import.meta.env.DEV, import.meta.env.MODE, import.meta.env.VITE_PACC_CONTINUIDAD,
);
