import { catalogLabel, categoryLabel } from "../../../shared/catalogLabels";
import { CategoryHelp } from "../../../shared/ui/PurchaseCategory";
import { SaveQuery, useFormDraft } from "../../../shared/ui/FormDraft";
import { useEffect, useRef, useState } from "react";
import { Dialog } from "../../../shared/ui";
import { catalogTerm, termError, type CatalogItem } from "../../catalog";
import type { Details } from "../api/lines";

type Props = {
  service: Details; verify: () => Promise<boolean>; close: () => void;
  currency: string;
  choose: (item: CatalogItem, priceCurrency: string | null) => void;
};

export function ItemPicker({ service, verify, close, currency, choose }: Props) {
  const copy = useFormDraft(["consulta", "insumos", currency]);
  const [text, input] = useState(copy.saved?.texto ?? "");
  const [query, search] = useState(() => ({ text: catalogTerm(text), page: 1 }));
  const [data, display] = useState<Awaited<ReturnType<Details["catalog"]>>>();
  const field = useRef<HTMLInputElement>(null);
  const [problem, explain] = useState(query.text === null ? termError : "");
  const [error, fail] = useState(false);
  useEffect(() => {
    if (query.text === null) return;
    const term = query.text;
    const request = new AbortController();
    async function load() {
      if (!await verify() || request.signal.aborted) return;
      const result = await service.catalog(term, query.page, request.signal);
      if (!request.signal.aborted) display(result);
    }
    load().catch(() => { if (!request.signal.aborted) fail(true); });
    return () => request.abort();
  }, [query, service, verify]);

  function find(page: number, value = query.text ?? "") {
    const term = catalogTerm(value);
    display(undefined);
    fail(false);
    explain(term === null ? termError : "");
    search({ page, text: term });
    if (term === null) field.current?.focus();
  }

  return <Dialog title="Insumos vigentes" close={close}>
    <form onSubmit={e => { e.preventDefault(); find(1, text); }}>
      <label>Nombre o código
        <input ref={field} placeholder="Ej. Papel A4" aria-invalid={!!problem} value={text}
          aria-describedby={problem ? "item-search-error item-search-hint" : "item-search-hint"}
          onChange={e => { input(e.target.value); explain(""); }} />
      </label>
      {problem && <small className="error" role="alert" id="item-search-error">{problem}</small>}
      <small hidden id="item-search-hint">Ej. papel A4 o INS-0002</small>
      <div className="actions">
        <button type="button" onClick={close}>Cancelar</button>
        <SaveQuery name="búsqueda de insumos" draft={copy} fields={{ texto: text }} />
        <button className="primary">Buscar</button>
      </div>
    </form>
    {query.text === null || catalogTerm(text) === null ? null : error ? <p role="alert" className="error">No se pudo consultar el catálogo. Vuelve a buscar.</p> :
      !data ? <p role="status">Consultando…</p> : <>
        <p role="status">{data.total === "1" ? "1 resultado" : data.total + " resultados"}. Página {query.page} al {data.fecha}</p>
        {data.moneda !== currency && <p role="status">{data.moneda ? "El catálogo está en " + data.moneda : "La moneda de referencia no está disponible"}. Indica el precio en {currency} para este ejercicio. No hay conversión automática.</p>}
        {!!data.items.length && <CategoryHelp />}
        {data.items.map(item => <button className="line-choice" type="button" key={item.codigo}
          onClick={() => choose(item, data.moneda)}>
          <strong>{item.codigo} - {item.nombre}</strong>
          <small>{categoryLabel} {catalogLabel(item.nombreUnspsc, item.codigoUnspsc)}</small>
          <small>Revisión {item.revision}</small>
          <small>{item.precioReferencia} {data.moneda} por {catalogLabel(item.nombreUnidad, item.codigoUnidad)}</small>
        </button>)}
        {(query.page > 1 || BigInt(data.total) > 20n) && <div className="actions">
          <button disabled={query.page === 1} onClick={() => find(query.page - 1)}>Anterior</button>
          <button disabled={BigInt(query.page * 20) >= BigInt(data.total)} onClick={() => find(query.page + 1)}>Siguiente</button>
        </div>}
      </>}
  </Dialog>;
}
