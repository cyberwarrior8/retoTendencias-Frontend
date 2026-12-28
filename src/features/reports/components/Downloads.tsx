import { useLayoutEffect, useRef, useState } from "react";
import { template, type Format, type orders } from "../api/orders";
import type { Report } from "../model/orders";

const labels = { csv: "CSV", xlsx: "Excel", pdf: "PDF", digecog: "DIGECOG de ensayo" };
const formats: Format[] = ["xlsx", "csv", "pdf"];
if (import.meta.env.DEV) formats.push("digecog");

function describe(data: Report) {
  const c = data.criteria;
  return [data.count === 1 ? "1 documento" : data.count + " documentos", "periodo " + c.periodoId, data.period.moneda, c.corte,
    c.departamentoId ? "departamento " + c.departamentoId : "toda la institución",
    c.trimestre ? "T" + c.trimestre : "todos los trimestres",
    c.proyectoId ? "proyecto " + c.proyectoId : "todos los proyectos", c.proveedor ?? "todos los proveedores",
    c.partidaId ? "partida " + c.partidaId : "todas las partidas"].join(", ");
}

function save(blob: Blob, name: string) {
  const a = document.createElement("a");
  const url = URL.createObjectURL(blob);
  try {
    a.href = url;
    a.download = name;
    a.click();
  } finally {
    window.setTimeout(() => URL.revokeObjectURL(url), 30_000);
  }
}

type Props = { service: ReturnType<typeof orders>; data?: Report; refreshAccess: () => void };
type Job = { snapshot: Report; format: Format; name: string; retry: number; state: "working" | "failed" | "done" };

export function Downloads({ service, data, refreshAccess }: Props) {
  const [job, track] = useState<Job>();
  const active = useRef<AbortController | null>(null);
  const downloadButtons = useRef<Partial<Record<Format, HTMLButtonElement | null>>>({});
  const section = useRef<HTMLElement>(null);
  const retryButton = useRef<HTMLButtonElement>(null);
  const focusAfterRetry = useRef(false);
  useLayoutEffect(() => {
    if (job?.state === "done" && focusAfterRetry.current) {
      focusAfterRetry.current = false;
      if (document.activeElement === document.body) {
        const original = data === job.snapshot ? downloadButtons.current[job.format] : null;
        (original ?? section.current)?.focus();
      }
    }
  }, [data, job]);
  useLayoutEffect(() => () => active.current?.abort(), [service]);

  async function start(snapshot: Report, format: Format, retry = 0) {
    if (active.current) return;
    const controller = new AbortController();
    active.current = controller;
    const { signal } = controller;
    const prefix = format === "digecog" ? template : "compras";
    const stamp = snapshot.criteria.corte.replace(/[^0-9T]/g, "");
    const name = [prefix, snapshot.period.periodoId, snapshot.period.moneda, stamp, crypto.randomUUID().slice(0, 8)].join("-")
      + "." + (format === "digecog" ? "csv" : format);
    const request = { snapshot, format, name, retry };
    track({ ...request, state: "working" });
    try {
      if (!await service.verify(signal)) {
        if (!signal.aborted) refreshAccess();
        return;
      }
      const file = await service.download(snapshot, format, signal);
      if (!await service.verify(signal)) {
        if (!signal.aborted) refreshAccess();
        return;
      }
      signal.throwIfAborted();
      save(file, name);
      focusAfterRetry.current = retry > 0 && document.activeElement === retryButton.current;
      track({ ...request, state: "done" });
    } catch {
      if (!signal.aborted) track({ ...request, state: "failed" });
    } finally {
      active.current = null;
    }
  }

  if (!job && !data) return null;
  // Un texto por región evita que el lector una las palabras del formato y de la selección.
  const message = job?.state === "working" ? "Preparando " + labels[job.format]
    : job?.state === "done" ? "Descarga iniciada de " + job.name : "";
  const attempt = job?.retry ? " Reintento " + job.retry + "." : "";
  const working = job?.state === "working";
  return <section ref={section} tabIndex={-1} className="surface order-export" aria-label="Descargas">
    {data && <>
      <div className="order-header">
        <h3>Descargar todas las páginas</h3>
        <div className="actions">
          {formats.map(format => <button key={format} ref={node => { downloadButtons.current[format] = node; }}
            disabled={working && job.format !== format} aria-disabled={working}
            onClick={() => { if (!working) void start(data, format); }}>Descargar {labels[format]}</button>)}
        </div>
      </div>
      {import.meta.env.DEV && <small>{template}. Muestra académica local, sin envío a terceros.</small>}
    </>}
    <div role="status" aria-atomic="true" className="order-status">
      {job && message ? message + "." + attempt + " Selección original " + describe(job.snapshot) : ""}
    </div>
    <div role="alert" aria-live="assertive" aria-atomic="true" className="error order-status">
      {job?.state === "failed" ? "No se pudo descargar " + labels[job.format] + "." + attempt
        + " Revisa la conexión y el acceso. Selección original " + describe(job.snapshot) : ""}
    </div>
    {(job?.state === "failed" || working && job.retry > 0) && <button ref={retryButton} aria-disabled={working}
      onClick={() => { if (!working) void start(job.snapshot, job.format, job.retry + 1); }}>
      Reintentar descarga original
    </button>}
  </section>;
}
