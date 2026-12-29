import { catalogLabel, categoryLabel } from "../../../shared/catalogLabels";
import { CategoryHelp } from "../../../shared/ui/PurchaseCategory";
import { References } from "../../../shared/ui/References";
import { useState } from "react";
import { Pager } from "../../../shared/ui";
import type { Rejection, Report } from "../api/imports";

const explanations: Record<string, string> = {
  ARCHIVO_INVALIDO: "Comprueba la integridad del XLSX o la codificación UTF-8 del CSV.",
  CABECERA_INVALIDA: "Usa las columnas de la plantilla en el orden original. En CSV, separa con comas.",
  COLUMNAS_INVALIDAS: "Corrige el número de columnas. Entrecomilla los textos con coma.",
  PLANTILLA_VERSION_NO_SOPORTADA: "Usa la versión PACC-REQ-V1.",
  PLANTILLA_VERSION_CONFLICTO: "La versión debe coincidir con la hoja Control.",
  SIN_FILAS: "Añade al menos una fila de datos.",
  LIMITE_FILAS: "Incluye como máximo 5 000 filas de datos.",
  TAMANO_INVALIDO: "Usa hasta 5 000 000 bytes y hasta 50 000 000 al descomprimir el XLSX.",
  INSUMO_INACTIVO: "Elige un código del catálogo vigente de tu institución.",
  FORMULA_NO_PERMITIDA: "Sustituye la fórmula por el valor de entrada.",
  CELDA_ERROR: "Corrige el error de la celda de origen y copia el valor.",
  CODIGO_REQUIERE_TEXTO: "Guarda el código como texto desde el inicio.",
  DECIMAL_REQUIERE_TEXTO: "Guarda el decimal como texto con punto y sin exponente.",
  MONTO_FUERA_DE_RANGO: "Revisa el límite del precio, la cantidad y sus importes.",
  REFERENCIA_NO_DISPONIBLE: "Corrige la referencia de la cabecera y vuelve a prevalidar.",
};

function reason(code: string, field: string) {
  if (code === "LINEA_INVALIDA") {
    if (field === "rubro") return "Escribe un rubro de 1 a 120 caracteres en una sola línea.";
    if (field === "descripcion_tecnica") return "Usa una descripción de hasta 2 000 caracteres.";
    return "Usa un decimal no negativo con punto, sin exponente y hasta " +
      (field === "precio_unitario" ? "dos" : "cuatro") + " decimales.";
  }
  return Object.hasOwn(explanations, code) ? explanations[code] : "Revisa el campo indicado y vuelve a prevalidar.";
}

export function ImportRows({ report, problem }: { report?: Report; problem?: Rejection }) {
  const [page, change] = useState(1);
  const size = 20;
  const first = (page - 1) * size;
  const total = Math.ceil((report?.rows.length ?? problem?.errors?.length ?? 0) / size);
  return <>
    {problem?.errors && <>
      <p className="inline-facts">
        <span>Filas validadas {problem.valid?.length ?? 0}</span>{" "}
        <span>Aplicadas 0</span>{" "}
        <span>Errores {problem.errors.length}</span>
      </p>
      {!!problem.valid?.length && <details>
        <summary>Filas válidas sin aplicar</summary>
        <p>{problem.valid.join(", ")}</p>
      </details>}
      {problem.errors.slice(first, first + size).map((error, i) =>
        <article className="import-row" key={first + i}>
          <strong>{Number(error.fila) ? "Fila " + error.fila : "General"} {error.campo}</strong>
          <div>{reason(error.codigo, error.campo)}<small>{error.codigo}</small></div>
          <div><small>Valor recibido</small><code>{error.valor || "Vacío"}</code></div>
        </article>)}
    </>}
    {!!report?.rows.length && <CategoryHelp />}
    {report?.rows.slice(first, first + size).map(row => <article className="import-row" key={row.fila}>
      <div><strong>Fila {row.fila}</strong><small>{row.lineaId ? "Aplicada" : "Validada"}</small></div>
      <div>
        <strong>{catalogLabel(row.nombreInsumo, row.codigoInsumo)}</strong>
        <small>Revisión {row.revisionInsumo}, unidad {row.codigoUnidad}</small>
        <small>{categoryLabel} {row.codigoUnspsc}, auxiliar {row.codigoAuxiliar}</small>
        {row.lineaId && <References values={{ Línea: row.lineaId }} />}
      </div>
      <div><small>Importe anual</small><strong>{row.importeAnual}</strong></div>
    </article>)}
    {total > 1 && <Pager page={page} total={total} change={change} />}
  </>;
}
