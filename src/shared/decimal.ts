// Solo para presentar cantidades. Un dato inválido debe quedar visible para poder corregirlo.
export function displayQuantity(value: string) {
  if (!/^\d+\.\d{1,4}$/.test(value)) return value;
  return value.replace(/0+$/, "").replace(/\.$/, "");
}

// Completar centavos sin redondear ni convertir el monto a coma flotante.
export function completeAmount(value: string) {
  if (!/^(?:0|[1-9]\d{0,15})(?:\.\d{0,2})?$/.test(value)) return value;
  const [units, cents = ""] = value.split(".");
  return units + "." + cents.padEnd(2, "0");
}
