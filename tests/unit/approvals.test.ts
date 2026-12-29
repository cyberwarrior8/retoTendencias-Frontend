import { expect, it, vi } from "vitest";
import { navigation } from "../../src/app/routes/protected";
import { ApiError } from "../../src/shared/api/client";
import { parseExact } from "../../src/shared/api/contract/numbers";
import { approvals, readFile, readQueue, readReceipt } from "../../src/features/approvals/api/approvals";
import { choices, criteria, matches, reconcile } from "../../src/features/approvals/model/filters";
import { allowed, command, failure, locationIssue, locationLabel, stage, validateReason } from "../../src/features/approvals/model/decisions";

const read = ["sesion.consultar", "requerimientos.consultar", "aprobaciones.consultar"];
const area = { sujeto: "director", rol: "director", tenantId: "101", departamentoId: "11", institucion: "A",
  permisos: [...read, "aprobaciones.aprobar_area", "aprobaciones.observar", "aprobaciones.rechazar"] };
const budget = { ...area, rol: "presupuesto", departamentoId: null,
  permisos: [...read, "aprobaciones.aprobar_presupuesto"] };
const row = { estadoPeriodo: "abierto", requerimientoId: "R1", estado: "en_revision", revisionActual: 3, departamentoId: 11, periodoId: 1,
  anio: 2026, moneda: "DOP", numeroLineas: 1, montoAnual: "20.03", instante: "2026-12-16T11:00:00Z" };
const [entry] = readQueue([row], area);
const data = command("3", "AprobarArea", " ");
const receipt = { ...row, accion: data.accion, estado: "aprobado_area", revisionActual: 4,
  referenciaOperacion: data.referenciaOperacion };

it("restringe la bandeja y las decisiones al perfil, ámbito y permiso específicos", () => {
  expect(navigation(["aprobaciones.consultar"], "#bandeja").current).toBeUndefined();
  expect(navigation(read, "#bandeja").current?.label).toBe("Aprobaciones");
  for (const patch of [{ tenantId: "0" }, { departamentoId: null }, { rol: "presupuesto" },
    { rol: "planificador" }, { permisos: ["requerimientos.consultar"] }]) {
    expect(stage({ ...area, ...patch })).toBeUndefined();
    expect(allowed({ ...area, ...patch })).toEqual([]);
  }
  expect(allowed(area)).toEqual(["AprobarArea", "Observar", "Rechazar"]);
  expect(allowed(budget)).toEqual(["AprobarPresupuesto"]);
  expect(allowed({ ...area, rol: "consultor" })).toEqual([]);
  expect(allowed({ ...area, permisos: [...read, "aprobaciones.observar"] })).toEqual(["Observar"]);
});

it("impide pedir detalle como consultor y enviar una decisión de otra unidad, etapa o revisión", async () => {
  const api = vi.fn();
  const signal = new AbortController().signal;
  const service = approvals(api, area, signal);
  await expect(approvals(api, { ...area, rol: "consultor" }, signal).dossier(entry)).rejects.toThrow();
  await expect(service.decide({ ...entry, departamentoId: "12" }, data)).rejects.toThrow();
  await expect(service.decide(entry, command("3", "AprobarPresupuesto", ""))).rejects.toThrow();
  await expect(service.decide(entry, command("4", "AprobarArea", ""))).rejects.toThrow();
  expect(api).not.toHaveBeenCalled();
});

it("reconoce importes exactos, evita mezclar áreas y conserva revisiones de 64 bits", () => {
  for (const patch of [{ montoAnual: "10.012" }, { montoAnual: 20.03 }, { departamentoId: 12 },
    { estado: "aprobado_area" }, { numeroLineas: 0 }, { periodoId: -1 }, { requerimientoId: "../R2" }])
    expect(() => readQueue([{ ...row, ...patch }], area)).toThrow();
  expect(() => readQueue([row, row], area)).toThrow();
  expect(() => readQueue([row], budget)).toThrow();
  const raw = JSON.stringify([row]).replace('"revisionActual":3', '"revisionActual":9007199254740993');
  const [large] = readQueue(parseExact(raw), area);
  const decision = command(large.revisionActual, "AprobarArea", " ✨ ");
  expect(decision).toMatchObject({ revisionEsperada: "9007199254740993", motivo: "✨" });
  const result = readReceipt({ ...receipt, referenciaOperacion: decision.referenciaOperacion,
    revisionActual: "9007199254740994" }, large, decision);
  expect(result.revisionActual).toBe("9007199254740994");
});

it("comprueba todas las referencias y el monto del recibo antes de confirmar", () => {
  expect(readReceipt(receipt, entry, data).revisionActual).toBe("4");
  for (const patch of [{ requerimientoId: "R2" }, { referenciaOperacion: crypto.randomUUID() },
    { accion: "Rechazar" }, { estado: "observado" }, { revisionActual: 3 }, { moneda: "USD" },
    { montoAnual: "20.02" }, { instante: "" }])
    expect(() => readReceipt({ ...receipt, ...patch }, entry, data)).toThrow();
});

it("cruza el detalle con la cronología y conserva una revisión posterior como solo lectura", () => {
  const history = ["borrador", "borrador", "en_revision", "aprobado_area"].map((state, i, states) => ({
    revision: i + 1, estado: state, estadoAnterior: states[i - 1] ?? null, autor: "demo", motivo: null,
    accion: ["Crear", "GuardarLineas", "EnviarRevision", "AprobarArea"][i], instante: row.instante,
  }));
  const line = { lineaId: crypto.randomUUID(), codigoInsumo: "B1", nombreInsumo: "Papel", codigoUnidad: "RES",
    revisionInsumo: 1, codigoAuxiliar: "A", codigoUnspsc: "C", rubro: "Oficina", descripcionTecnica: null,
    precioUnitario: "10.01", cantidadT1: "0.5", cantidadT2: "1.5", cantidadT3: "0", cantidadT4: "0",
    importeT1: "5.01", importeT2: "15.02", importeT3: "0.00", importeT4: "0.00", importeAnual: "20.03" };
  const detail = { ...row, lineas: [line], revision: 3 };
  expect(readFile(entry, history.slice(0, 3), detail).stale).toBe(false);
  expect(readFile(entry, history, { ...detail, revision: 4, estado: "aprobado_area" }).stale).toBe(true);
  expect(() => readFile(entry, history, detail)).toThrow();
  expect(() => readFile(entry, history.slice(0, 3), { ...detail, montoAnual: "20.02" })).toThrow();
});

it("exige motivo solo al observar o rechazar y cuenta caracteres Unicode", () => {
  expect(data.motivo).toBeNull();
  expect(command("4", "AprobarPresupuesto", "").motivo).toBeNull();
  for (const action of ["Rechazar", "Observar"] as const) {
    expect(() => command("4", action, " \t\n ")).toThrow();
    expect(validateReason(action, "📦".repeat(1000))).toBeUndefined();
    expect(validateReason(action, "📦".repeat(1001))).toBeTruthy();
    expect(validateReason(action, "A\0B")).toBeTruthy();
  }
});

it("separa la falta de techo, el consumo de saldo, el conflicto y la respuesta incierta", () => {
  const problem = (code: string) => failure(new ApiError(409, { code, errors: { montoAnual: ["Techo PROYECTO."] } }));
  expect(problem("TECHO_NO_CONFIGURADO")?.message).toContain("Falta configurar un techo en el nivel PROYECTO");
  expect(problem("PRESUPUESTO_INSUFICIENTE")?.message).toContain("Saldo insuficiente en el nivel PROYECTO");
  expect(problem("REVISION_OBSOLETA")).toMatchObject({ locked: true, reload: true });
  expect(problem("PERIODO_NO_DISPONIBLE")?.message).toContain("periodo");
  expect(failure(new ApiError(503, { code: "AUDITORIA_NO_DISPONIBLE" }))?.message).toContain("revirtió");
  expect(failure(new ApiError(503, null))).toBeUndefined();
  expect(failure(new Error())).toBeUndefined();
});

it("exige una ubicación real solo para solicitar cambios y conserva los 1 000 caracteres de la opinión", () => {
  const quantity = { seccion: "cantidad", linea: 2, trimestre: 3 };
  expect(() => command("4", "Observar", "Revisar")).toThrow();
  expect(() => command("4", "Rechazar", "Terminar", quantity)).toThrow();
  expect(locationIssue("Observar", { seccion: "linea", linea: 2 }, 1)).toBeTruthy();
  expect(locationIssue("Observar", { ...quantity, trimestre: 5 })).toBeTruthy();
  expect(locationIssue("Observar", { seccion: "cantidad", linea: 1 })).toBeTruthy();
  expect(locationIssue("Observar", { seccion: "cabecera", linea: 1 })).toBeTruthy();
  expect(locationLabel(quantity)).toBe("Línea 2, cantidad del T3");
  expect(command("3", "Observar", "📦".repeat(1000), quantity).ubicacion).toEqual(quantity);
  expect(() => command("3", "Observar", "x".repeat(1001), quantity)).toThrow();
  expect(command("3", "Observar", "  Revisar  ", { seccion: "cabecera" }).motivo).toBe("Revisar");
});

it("acota el periodo por ejercicio, diferencia nombres repetidos y retira filtros sin opciones", () => {
  const context = { desde: "2026-11-01", hasta: "2026-12-15", departamento: "Archivo" };
  const submitted = (values: Partial<typeof row> & { contexto?: typeof context }) =>
    ({ ...row, ...values, estado: "aprobado_area" });
  const rows = readQueue([
    submitted({ contexto: context }),
    submitted({ requerimientoId: "R2", anio: 2027, periodoId: 2, departamentoId: 12, contexto: context }),
    submitted({ requerimientoId: "R3", anio: 2027, periodoId: 3, contexto: context }),
    submitted({ requerimientoId: "R4", periodoId: 4, departamentoId: 13 }),
  ], budget);
  const options = choices(rows, "2027", true);
  expect(options.years).toEqual(["2027", "2026"]);
  expect(options.periods.map(item => item.label)).toEqual([
    "01/11/2026 – 15/12/2026 (ID 2)", "01/11/2026 – 15/12/2026 (ID 3)",
  ]);
  expect(options.departments.map(item => item.label)).toEqual(["Archivo (ID 11)", "Archivo (ID 12)", "Departamento 13"]);
  expect(choices(rows, "2026", true).periods.at(-1)?.label).toBe("Periodo 4");
  expect(choices(rows, "", false).departments).toEqual([]);
  const filter = criteria({ anio: "2027", departamento: "12", periodo: "2", texto: "archivo" });
  expect(rows.filter(item => matches(item, filter))).toEqual([rows[1]]);
  expect(reconcile(rows, { ...filter, periodo: "1" }, true)).toEqual({ ...filter, periodo: "" });
  expect(reconcile([rows[0]], filter, true)).toEqual(criteria({ texto: "archivo" }));
  expect(reconcile(rows, filter, false).departamento).toBe("");
});
