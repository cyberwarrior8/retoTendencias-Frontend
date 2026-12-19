// String.Trim de .NET usa White_Space. JavaScript trim también quitaría U+FEFF.
export function validSupplier(value: unknown): value is string {
  return typeof value === "string" && value.length > 0 && value.length <= 120 &&
    !/^\p{White_Space}|\p{White_Space}$|\p{Cc}/u.test(value);
}
