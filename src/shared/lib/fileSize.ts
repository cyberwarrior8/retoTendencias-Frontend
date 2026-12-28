export function fileSize(bytes: number) {
  return bytes === 1 ? "1 byte" : bytes.toLocaleString("es-DO") + " bytes";
}
