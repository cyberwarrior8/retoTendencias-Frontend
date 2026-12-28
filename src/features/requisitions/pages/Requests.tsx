import { SymbolIcon } from "../../../shared/ui/Symbol";
import { useRef, useState } from "react";
import {
  Badge,
  Dialog,
  ErrorSummary,
  Field,
  Notice,
  Pager,
  Timeline,
} from "../../../shared/ui";
import type { Item } from "../../../shared/auth/scope";

type Props = {
  rows: Item[];
  year: string;
  drafts: Record<string, string>;
  edit: (key: string, value: string) => void;
};
function RequestStatus({ state }: { state: Item["state"] }) {
  const tone = state === "Aprobado Área" ? "positive" : state === "Observado" ? "attention"
    : state === "En Revisión" ? "pending" : "neutral";
  return <Badge tone={tone}>{state}</Badge>;
}

export function Requests({ rows, year, drafts, edit }: Props) {
  const searchInput = useRef<HTMLInputElement>(null);
  const [query, search] = useState(""),
    [state, filter] = useState(""),
    [page, change] = useState(1),
    [selected, select] = useState<Item>();
  const matches = rows.filter((row) =>
    (!state || state === row.state) && (row.name + " " + row.id)
      .toLocaleLowerCase("es")
      .includes(query.trim().toLocaleLowerCase("es")),
  );
  const visible = matches.slice((page - 1) * 3, page * 3);
  return (
    <>
      <div className="toolbar request-tools">
        <div className="request-search"><SymbolIcon name="search" />
        <input
          ref={searchInput}
          type="search"
          aria-label="Buscar requerimientos"
          aria-description="Nombre o referencia"
          placeholder="Ej. Papel"
          value={query}
          onChange={(e) => {
            search(e.target.value);
            change(1);
          }}
        />
        </div>
        <select aria-label="Filtrar por estado" value={state}
          onChange={event => { filter(event.target.value); change(1); }}>
          <option value="">Todos los estados</option>
          {[...new Set(rows.map(row => row.state))].map(value => <option key={value}>{value}</option>)}
        </select>
        <span role="status">{matches.length} {matches.length === 1 ? "resultado" : "resultados"}</span>
      </div>
      {!matches.length ? (
        <Notice title="Sin coincidencias">
          <button
            onClick={() => {
              searchInput.current?.focus();
              search("");
              filter("");
              change(1);
            }}
          >
            Limpiar búsqueda
          </button>
        </Notice>
      ) : (
        <div className="surface requests">
          <div
            className="scroll"
            role="region"
            tabIndex={0}
            aria-label="Requerimientos por trimestre"
          >
            <table>
              <caption>Distribución trimestral de {year} en DOP</caption>
              <thead>
                <tr>
                  <th scope="col" rowSpan={2}>
                    Requerimiento
                  </th>
                  <th scope="col" rowSpan={2}>
                    Estado
                  </th>
                  <th colSpan={4} scope="colgroup">
                    Importes por trimestre
                  </th>
                  <th scope="col" rowSpan={2}>
                    Anual
                  </th>
                </tr>
                <tr>
                  {[1, 2, 3, 4].map((n) => (
                    <th scope="col" key={n}>
                      T{n}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {visible.map((row) => (
                  <tr key={row.id}>
                    <th scope="row">
                      <button className="link" onClick={() => select(row)}>
                        {row.name}
                      </button>
                      <small>
                        {row.id}
                        {drafts[row.id] ? " (en edición)" : ""}
                      </small>
                    </th>
                    <td>
                      <RequestStatus state={row.state} />
                    </td>
                    {row.quarters.map((v, i) => (
                      <td key={i}>{v}</td>
                    ))}
                    <td>
                      <strong>{row.amount}</strong>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="compact">
            <small>Ejercicio {year} DOP</small>
            {visible.map((row) => (
              <article key={row.id}>
                <button className="link" onClick={() => select(row)}>
                  {row.name}
                </button>
                <small>
                  {row.id}
                  {drafts[row.id] ? " (en edición)" : ""}
                </small>
                <p>
                  <RequestStatus state={row.state} />
                </p>
                <strong>Anual {row.amount}</strong>
                <details>
                  <summary>Ver trimestres</summary>
                  {row.quarters.map((amount, i) => (
                    <div className="metric" key={i}>
                      <span>T{i + 1}</span>
                      {amount}
                    </div>
                  ))}
                </details>
              </article>
            ))}
          </div>
          {matches.length > 3 && (
            <Pager
              page={page}
              total={Math.ceil(matches.length / 3)}
              change={change}
            />
          )}
        </div>
      )}
      {selected && (
        <Detail
          row={selected}
          value={drafts[selected.id] || ""}
          edit={(v) => edit(selected.id, v)}
          close={() => select(undefined)}
        />
      )}
    </>
  );
}
function Detail({
  row,
  value,
  edit,
  close,
}: {
  row: Item;
  value: string;
  edit: (v: string) => void;
  close: () => void;
}) {
  const [mode, set] = useState<"detail" | "edit" | "invalid" | "valid">(
    "detail",
  );
  const focus = () =>
    document.querySelector<HTMLTextAreaElement>("dialog textarea")?.focus();
  return (
    <Dialog title={row.name} close={close}>
      <p>
        {row.id}<small>{row.department}</small>
      </p>
      <RequestStatus state={row.state} />
      <Timeline
        events={[{ title: "Origen", detail: row.id + ". Revisión 1" }]}
      />
      {row.reason && <p>{row.reason}</p>}
      {mode === "detail" ? (
        <div className="actions">
          <button onClick={close}>Cerrar</button>
          {row.action && (
            <button
              className="primary"
              onClick={() => {
                set("edit");
                requestAnimationFrame(focus);
              }}
            >
              {row.action}
            </button>
          )}
        </div>
      ) : (
        <form
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            set(value.trim() ? "valid" : "invalid");
            if (!value.trim()) focus();
          }}
        >
          {mode === "invalid" && (
            <ErrorSummary message="Revisar comentario" focus={focus} />
          )}
          <Field
            label="Comentario del ejemplo"
            value={value}
            onChange={(v) => {
              edit(v);
              set("edit");
            }}
            hint="Ej. Revisar el origen del importe"
            error={
              mode === "invalid"
                ? "Escribe un comentario para continuar."
                : undefined
            }
          />
          <p role="status">
            {mode === "valid" ? "Validación local completada. Sin envío." : ""}
          </p>
          <div className="actions">
            <button type="button" onClick={close}>
              Volver a la lista
            </button>
            <button type="button" disabled={!value} onClick={close}>
              <SymbolIcon name="bookmark" />Guardar para después
            </button>
            <button className="primary">Validar ejemplo</button>
          </div>
        </form>
      )}
    </Dialog>
  );
}
