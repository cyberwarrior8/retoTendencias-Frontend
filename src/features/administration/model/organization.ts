import { labelKey } from "../../../shared/references";
import { ApiError } from "../../../shared/api/client";
import type { Data, Kind, Manager, OrgNode } from "../api/organization";

export const labels: Record<Kind, string> = {
  direccion: "Dirección", departamento: "Departamento", unidad: "Unidad",
  centro_costo: "Centro de costo", area: "Área",
};
export const parentType: Record<Kind, Kind | null> = {
  direccion: null, departamento: "direccion", unidad: "departamento",
  centro_costo: "unidad", area: "unidad",
};

export function directory(nodes: OrgNode[], managers: Manager[]) {
  const byId = new Map(nodes.map(node => [node.nodoId, node]));
  const children = new Map<string | null, OrgNode[]>();
  if (byId.size !== nodes.length) throw new Error("Identificador repetido");
  for (const node of nodes) {
    const parent = node.padreId === null ? null : byId.get(node.padreId);
    if ((parent === null ? null : parent?.tipo) !== parentType[node.tipo] ||
        (node.activa && parent?.activa === false)) throw new Error("Jerarquía incompatible");
    const siblings = children.get(node.padreId) ?? [];
    siblings.push(node);
    children.set(node.padreId, siblings);
  }
  const active = nodes.filter(node => node.activa);
  const signature = (node: OrgNode) => JSON.stringify([labelKey(node.codigo), labelKey(node.nombre), node.activa]);
  const repetitions = new Map<string, number>();
  for (const node of nodes) {
    const key = signature(node);
    repetitions.set(key, (repetitions.get(key) ?? 0) + 1);
  }
  return {
    nodes, active, byId, children,
    title(node: OrgNode) {
      return (repetitions.get(signature(node)) ?? 0) > 1 ? node.nombre + " (ID " + node.nodoId + ")" : node.nombre;
    },
    search(query: string) {
      const term = labelKey(query);
      if (!term) return [];
      const exact: OrgNode[] = [];
      const partial: OrgNode[] = [];
      for (const node of nodes) {
        const code = labelKey(node.codigo);
        const name = labelKey(node.nombre);
        if (node.nodoId === term || code === term || name === term) exact.push(node);
        else if (code.includes(term) || name.includes(term)) partial.push(node);
      }
      return exact.length ? exact : partial;
    },
    path(node: OrgNode) {
      const path = [node];
      while (path[0].padreId) path.unshift(byId.get(path[0].padreId)!);
      return path;
    },
    parents: (type: Kind) => active.filter(node => node.tipo === parentType[type]),
    managers({ tipo, padreId }: Data, current: OrgNode | null) {
      const parent = padreId && byId.get(padreId);
      const department = tipo === "departamento" ? current?.nodoId
        : tipo === "unidad" ? padreId : parent && parent.padreId;
      return managers.filter(user => {
        const branch = byId.get(user.departamentoId);
        if (!branch?.activa || branch.tipo !== "departamento") return false;
        return tipo === "direccion" ? branch.padreId === current?.nodoId : branch.nodoId === department;
      });
    },
  };
}
export type Directory = ReturnType<typeof directory>;

export function draft(node: OrgNode | null, parent: OrgNode | null): Data {
  if (node) {
    const { tipo, codigo, nombre, padreId, responsableId } = node;
    return { tipo, codigo, nombre, padreId, responsableId };
  }
  const tipo = parent?.tipo === "direccion" ? "departamento" : parent?.tipo === "departamento"
    ? "unidad" : parent?.tipo === "unidad" ? "centro_costo" : "direccion";
  return { tipo, codigo: "", nombre: "", padreId: parent?.nodoId ?? null, responsableId: null };
}

export type Issue = { message: string; field?: keyof Data; reload?: boolean };

export function validate(data: Data, tree: Directory, node: OrgNode | null): Issue | undefined {
  if (!/^[A-Z0-9_-]{1,32}$/.test(data.codigo))
    return { field: "codigo", message: "Usa de 1 a 32 letras de A a Z, números, guiones o guiones bajos." };
  if (!data.nombre || data.nombre.length > 200 || /[\x00-\x1F\x7F-\x9F]/.test(data.nombre))
    return { field: "nombre", message: "Indica un nombre de hasta 200 caracteres." };
  if (data.tipo === "direccion" ? data.padreId !== null
    : !tree.parents(data.tipo).some(parent => parent.nodoId === data.padreId))
    return { field: "padreId", message: "Selecciona un nivel superior vigente." };
  if (data.responsableId !== null && !tree.managers(data, node).some(user => user.usuarioId === data.responsableId))
    return { field: "responsableId", message: "Elige un responsable disponible o retira la asignación." };
}

export function conflict(error: unknown): Issue {
  if (error instanceof ApiError) {
    const problem = error.problem as { code?: string } | null;
    if (error.status === 404 || problem?.code === "REVISION_OBSOLETA")
      return { message: "Otra persona modificó o cerró esta versión. Actualiza la estructura antes de editar.", reload: true };
    switch (problem?.code) {
      case "RESPONSABLE_SUBORDINADO":
        return { message: "Hay un responsable incompatible en un centro de costo o área de esta unidad. Retira esa asignación antes de modificar la unidad." };
      case "NODO_REFERENCIADO":
        return { message: "Se mantienen vínculos con niveles vigentes, usuarios o techos presupuestarios. Revisa esas referencias antes de continuar." };
      case "CODIGO_OCUPADO":
        return { message: "Este código ya está vigente para el mismo tipo.", field: "codigo" };
      case "PADRE_NO_DISPONIBLE":
        return { message: "El nivel superior ya no está disponible para esta relación. Elige otro o actualiza la estructura.", field: "padreId" };
      case "RESPONSABLE_NO_DISPONIBLE":
        return { message: "El responsable ya no está disponible para este departamento. Elige otro o retira la asignación.", field: "responsableId" };
      case "AUDITORIA_NO_DISPONIBLE":
        return { message: "No se guardó el cambio porque falló el registro de auditoría. Inténtalo de nuevo más tarde." };
    }
    if (error.status === 422 || error.status === 400)
      return { message: "No se guardó el cambio. Revisa los datos y los vínculos." };
  }
  return { message: "No se pudo confirmar el cambio. Actualiza la estructura antes de repetirlo.", reload: true };
}
