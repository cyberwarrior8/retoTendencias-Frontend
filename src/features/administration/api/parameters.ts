// Solo convertir a Number los enteros que vuelven a producir el literal original.
// JSON.rawJSON conserva el resto como números al preparar el formulario y el PUT.
const json = JSON as typeof JSON & {
  rawJSON?: (source: string) => object;
  isRawJSON?: (value: unknown) => value is { rawJSON: string };
};

export class PrecisionError extends Error {
  constructor() {
    super("No se puede conservar la precisión de los parámetros. Usa un navegador actualizado.");
  }
}

export function parseExact(text: string): unknown {
  return JSON.parse(text, (_key: string, value: unknown, context?: { source?: string }) => {
    if (typeof value !== "number") return value;
    if (!context?.source || !json.rawJSON || !json.isRawJSON) throw new PrecisionError();
    return Number.isSafeInteger(value) && String(value) === context.source
      ? value : json.rawJSON(context.source);
  });
}

export function parameterObject(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value) && !json.isRawJSON?.(value);
}

export function numberLiteral(value: unknown): unknown {
  return json.isRawJSON?.(value) ? value.rawJSON : value;
}
