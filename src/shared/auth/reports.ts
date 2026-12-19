export function reportScope(role: string | undefined, department: string | null) {
  return department === null ? role === "auditor" || role === "autoridad" : role === "consultor";
}
