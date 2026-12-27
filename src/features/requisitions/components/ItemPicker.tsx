import { useEffect, useState } from "react";
import { Dialog } from "../../../shared/ui";
import type { CatalogItem } from "../../catalog";
import type { Details } from "../api/lines";

type Props = {
  service: Details; verify: () => Promise<boolean>; close: () => void;
  choose: (item: CatalogItem) => void;
};

export function ItemPicker({ service, verify, close, choose }: Props) {
  const [text, input] = useState("");
  const [query, search] = useState({ text: "", page: 1 });
  const [data, display] = useState<Awaited<ReturnType<Details["catalog"]>>>();
  const [error, fail] = useState(false);
  useEffect(() => {
    const request = new AbortController();
    async function load() {
      if (!await verify() || request.signal.aborted) return;
      const result = await service.catalog(query.text, query.page, request.signal);
      if (!request.signal.aborted) display(result);
    }
    load().catch(() => { if (!request.signal.aborted) fail(true); });
    return () => request.abort();
  }, [query, service, verify]);

  function find(page: number, text = query.text) {
    display(undefined);
    fail(false);
    search({ page, text });
  }

  return <Dialog title="Insumos vigentes" close={close}>
    <form onSubmit={e => { e.preventDefault(); find(1, text.trim()); }}>
      <label>Nombre o código<input aria-describedby="item-search-hint" value={text} onChange={e => input(e.target.value)} /></label>
      <small className="draft-hint" id="item-search-hint">Ej. papel A4 o INS-0002</small>
      <div className="actions">
        <button type="button" onClick={close}>Cancelar</button>
        <button className="primary">Buscar</button>
      </div>
    </form>
    {error ? <p role="alert" className="error">No se pudo consultar el catálogo. Vuelve a buscar.</p> :
      !data ? <p role="status">Consultando…</p> : <>
        <p role="status">{data.total === "1" ? "1 resultado" : data.total + " resultados"} · Página {query.page} · {data.fecha}</p>
        {data.items.map(item => <button className="line-choice" type="button" key={item.codigo}
          onClick={() => choose(item)}>
          <strong>{item.codigo} · {item.nombre}</strong>
          <small>Revisión {item.revision} · {item.codigoUnidad} · {item.precioReferencia} {data.moneda}</small>
        </button>)}
        {(query.page > 1 || BigInt(data.total) > 20n) && <div className="actions">
          <button disabled={query.page === 1} onClick={() => find(query.page - 1)}>Anterior</button>
          <button disabled={BigInt(query.page * 20) >= BigInt(data.total)} onClick={() => find(query.page + 1)}>Siguiente</button>
        </div>}
      </>}
  </Dialog>;
}
