import { afterEach, expect, it, vi } from "vitest";
import { readAllocation, readBalances, readCatalog, readOptions, budget, type Filters } from "../../src/features/budget/api/budget";
import { allocation, formatAmount } from "../../src/features/budget/model/allocation";
import { caption, money } from "../../src/features/budget/model/budget";
import { createClient } from "../../src/shared/api/client";
import { readSession } from "../../src/shared/api/contract/session";
import { navigation } from "../../src/app/routes/protected";

const year = { ejercicioId: "1001", anio: 2026, moneda: "DOP", vigente: true };
const department = { departamentoId: "11", codigo: "D1", nombre: "Área A" };
const project = { id: "13", tipo: "proyecto", codigo: "P1", nombre: "Centro", padreId: null } as const;
const source = { id: "27", tipo: "fuente", codigo: "F1", nombre: "Fondo", padreId: null } as const;
const query: Filters = { year, department, project, source };
const base = { ejercicioId: 1001, moneda: "DOP", nivel: "INSTITUCIONAL", departamentoId: null,
  proyectoId: null, fuenteId: null, techoId: 1, revision: 1, monto: "9999999999999999.99",
  disponible: "9999999999999999.98", condicion: "DISPONIBLE" };
const dept = { ...base, nivel: "DEPARTAMENTAL", departamentoId: 11, techoId: 2, monto: "0.00",
  disponible: "0.00", condicion: "CERO" };
const general = { ...base, nivel: "PROYECTO", proyectoId: 13, techoId: 3, disponible: "0.00", condicion: "AGOTADO" };
const share = { ...general, nivel: "PARTICIPACION", departamentoId: 11, techoId: 4 };
const missing = { ...general, fuenteId: 27, techoId: null, revision: null, monto: null,
  disponible: null, condicion: "TECHO_NO_CONFIGURADO" };

afterEach(() => vi.unstubAllGlobals());

it("limita el menú y rechaza departamentos ajenos o ambiguos", () => {
  expect(navigation([], "#techos").current).toBeUndefined();
  expect(navigation(["techos.consultar"], "#techos", true).current).toBeUndefined();
  expect(navigation(["techos.consultar"], "#techos", false, "11").current?.id).toBe("techos");
  const options = { ejercicios: [year], departamentos: [department] };
  expect(readOptions(options, "11").departments).toEqual([department]);
  expect(() => readOptions(options, "12")).toThrow();
  expect(() => readOptions({ ...options, ejercicios: [year, year] }, null)).toThrow();
  expect(() => readOptions({ ...options, departamentos: [department, department] }, null)).toThrow();
});

it("valida el ejercicio y la jerarquía sin mezclar identificadores de dimensiones distintas", () => {
  const parent = { ...project, tipo: "programa" };
  const child = { ...project, tipo: "subprograma", padreId: "13" };
  const data = { ...year, clasificadores: [project, parent, child], auxiliares: [], clasificaciones: [] };
  expect(() => readCatalog({ ...data, clasificaciones: [{ clasificacionId: 1, partidaId: 1, actividadId: 2,
    proyectoId: null, fondoId: 3, fuenteId: 4, financiadorId: 5, codigoAuxiliar: "AJENO" }] }, year)).toThrow();
  expect(readCatalog(data, year).items).toEqual(data.clasificadores);
  expect(() => readCatalog({ ...data, ejercicioId: "2001" }, year)).toThrow();
  expect(() => readCatalog({ ...data, moneda: "USD" }, year)).toThrow();
  expect(() => readCatalog({ ...data, clasificadores: [project, child] }, year)).toThrow();
});

it("distingue ausente de cero y agotado y conserva todos los centavos", () => {
  const results = readBalances([base, dept, general, share, missing], query);
  expect(results.map(item => item.disponible)).toEqual([base.disponible, "0.00", "0.00", "0.00", null]);
  expect(money(results[0].monto!)).toBe("9,999,999,999,999,999.99");
  expect(money(results[0].disponible!)).toBe("9,999,999,999,999,999.98");
  expect(caption(results[4], query, "A")).toEqual(["Proyecto por fuente", "P1 - Centro con fuente F1 - Fondo"]);
  expect(() => readBalances([base, dept, missing], query)).toThrow();
  expect(readBalances([base, dept], { year, department })).toHaveLength(2);
});

it("descarta respuestas incompletas, de otros filtros o incompatibles con el saldo", () => {
  for (const invalid of [{ moneda: "USD" }, { ejercicioId: 2001 }, { disponible: "1.000" },
    { disponible: "9999999999999999.99", monto: "9999999999999999.98" }, { monto: 1 },
    { monto: "10000000000000000.00" }, { disponible: "0.00" }, { condicion: "OTRO" }, { revision: null }])
    expect(() => readBalances([{ ...base, ...invalid }, dept], { year, department })).toThrow();
  expect(() => readBalances([base, dept], query)).toThrow();
  expect(() => readBalances([base, { ...dept, departamentoId: 12 }, missing], query)).toThrow();
  for (const invalid of [{ fuenteId: 28 }, { proyectoId: 15 }, { monto: "0.00" }, { techoId: 7 }])
    expect(() => readBalances([base, dept, general, share, { ...missing, ...invalid }], query)).toThrow();
});

it("conserva el departamento de 64 bits desde la sesión hasta la consulta autorizada", async () => {
  const id = "9223372036854775807";
  const principal = { sujeto: "a", rol: "planificador", tenantId: 101, institucion: "A",
    departamentoId: id, permisos: ["sesion.consultar", "techos.consultar"] };
  const send = vi.fn(async (url: URL) => {
    const payload = url.pathname.endsWith("/sesion") ? principal
      : url.pathname.endsWith("/presupuesto") ? { ejercicios: [year], departamentos: [{ ...department, departamentoId: id }] }
      : [base, { ...dept, departamentoId: id }, general, { ...share, departamentoId: id }, missing];
    return new Response(JSON.stringify(payload).replace(JSON.stringify(id), id));
  });
  vi.stubGlobal("fetch", send);
  const controller = new AbortController();
  const api = createClient("http://localhost/api/v1", "demo", controller.signal, vi.fn());
  const session = await api("sesion", value => readSession(value, "a"));
  const service = budget(api, session.departamentoId);
  const options = await service.scopes(controller.signal);
  const result = await service.balances({ ...query, department: options.departments[0] }, controller.signal);
  expect(session.departamentoId).toBe(id);
  expect(result[1].departamentoId).toBe(id);
  expect(send.mock.calls[2][0].toString()).toBe(
    "http://localhost/api/v1/presupuesto/1001/disponibilidad?departamentoId=" + id + "&proyectoId=13&fuenteId=27");
});

it("el reparto usa importes asignados y no duplica proyectos ni reservas", () => {
  const cap = <T extends object>(row: T, amount: string) => ({ ...row, monto: amount, disponible: "1.00", condicion: "DISPONIBLE" });
  const rows = [cap(base, "1000000.00"), cap(dept, "400000.00"),
    cap(general, "350000.00"), cap(share, "200000.00"),
    { ...cap(dept, "350000.00"), departamentoId: 12, techoId: 5 },
    { ...cap(share, "100000.00"), departamentoId: 12, techoId: 6 },
    { ...cap(general, "350000.00"), fuenteId: 27, techoId: 7 }];
  const plan = allocation(readAllocation(rows, year, null));
  expect(formatAmount(plan.total - plan.distributed)).toBe("250,000.00");
  expect(formatAmount(plan.freeDepartment("11"))).toBe("200,000.00");
  expect(formatAmount(plan.freeProject("13"))).toBe("50,000.00");
  expect(plan.freeSource("13")).toBe(0n);
  expect(() => readAllocation(rows, year, "11")).toThrow();
  expect(() => readAllocation([...rows, rows[1]], year, null)).toThrow();
  expect(() => readAllocation([{ ...share, fuenteId: 27 }], year, null)).toThrow();
  expect(formatAmount(-1n)).toBe("−0.01");
});

it("aparta reservas sin participación y usa el límite institucional para fuentes históricas", () => {
  const amount = (value: string) => ({ monto: value, disponible: value, condicion: "DISPONIBLE" });
  const plan = allocation(readAllocation([
    { ...base, ...amount("100.00") },
    { ...dept, ...amount("70.00"), sinParticipacion: "60.00" },
    { ...general, ...amount("500.00"), sinParticipacion: "60.00" },
    { ...general, ...amount("400.00"), fuenteId: 27, techoId: 7 },
  ], year, null));
  expect(plan.freeDepartment("11")).toBe(1000n);
  expect(plan.freeProject("13")).toBe(4000n);
  expect(plan.freeSource("13")).toBe(-30000n);
});
