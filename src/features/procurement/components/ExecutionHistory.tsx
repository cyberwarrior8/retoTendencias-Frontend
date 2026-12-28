import { displayQuantity } from "../../../shared/decimal";
import { Badge } from "../../../shared/ui";
import { available, display, quantified, remaining, stages, type Execution, type Stage, type Target } from "../model/execution";

const labels: Record<Stage, string> = {
  orden: "Ordenado", contrato: "Contratado", recepcion: "Recibido", factura: "Facturado", pago: "Pagado",
};

type Props = { data: Execution; select?: (target: Target) => void; disabled: boolean };

export function BalanceView({ data, origin }: { data: Execution; origin: string | null }) {
  const b = data.balances.get(origin)!;
  const units = b.children.length > 0 && quantified(b.children[0]);
  return <>
    <small className="inline-facts">
      <span>Aplicado {display(b.usedAmount)} {data.moneda}</span>{" "}
      {units && <span>{displayQuantity(display(b.usedUnits, 4))} {data.unit}</span>}
    </small>
    <strong className="inline-facts">
      <span>Disponible {display(available(b))} {data.moneda}</span>{" "}
      {units && <span>{displayQuantity(display(remaining(b), 4))} {data.unit}</span>}
    </strong>
  </>;
}

function focusOrigin(id: string | null) {
  const row = document.getElementById("execution-" + (id ?? "root"));
  row?.focus();
  row?.scrollIntoView({ block: "center" });
}

export function ExecutionHistory({ data, select, disabled }: Props) {
  const due = data.totals.factura - data.totals.pago;
  function actions(origin: string | null) {
    const b = data.balances.get(origin)!;
    if (!b.children.length) return null;
    const active = available(b) > 0n && (!quantified(b.children[0]) || remaining(b) > 0n);
    return <div className="execution-balance">
      <BalanceView data={data} origin={origin} />
      {!active ? <small>Sin saldo para nuevos registros</small> : select && <div className="actions">
        {b.children.map(tipo => <button key={tipo} disabled={disabled}
          onClick={() => select({ tipo, origenId: origin })}>Registrar {stages[tipo].toLowerCase()}</button>)}
      </div>}
    </div>;
  }
  return <>
    <section className="surface" aria-label="Acumulados confirmados">
      <div className="purchase-heading">
        <h3>Acumulados confirmados en {data.moneda}</h3>
        <Badge tone={due > 0n ? "pending" : data.totals.factura > 0n ? "positive" : "neutral"}>
          {"Pendiente de pago " + display(due) + " " + data.moneda}
        </Badge>
      </div>
      <dl className="execution-totals">
        {(Object.keys(stages) as Stage[]).map(key =>
          <div key={key}><dt>{labels[key]}</dt><dd>{display(data.totals[key])}</dd></div>)}
      </dl>
      <details className="calculation">
        <summary>Cómo se calcula el saldo</summary>
        <p>El pendiente de pago es lo facturado menos lo pagado. Cada etapa se cuenta por separado.</p>
        <p>El hito «Ejecutado» del plan está pendiente de definición.</p>
      </details>
    </section>
    <section className="surface" aria-label="Historial confirmado">
      <div className="purchase-heading">
        <h3>Historial confirmado ({data.movements.length})</h3>
        <small>Por orden de registro. Ejercicio {data.year}</small>
      </div>
      <div id="execution-root" className="purchase-pair" tabIndex={-1}>
        <div><strong>Solicitud SC-{data.solicitudId}</strong>
          <small className="inline-facts">
            <span>{display(data.balances.get(null)!.amount)} {data.moneda}</span>{" "}
            <span>{displayQuantity(data.quantity)} {data.unit}</span>
          </small></div>
        {actions(null)}
      </div>
      {!data.movements.length && <p>Todavía no hay documentos de ejecución.</p>}
      <ol className="execution-history">
        {data.movements.map(doc => {
          const parent = data.balances.get(doc.origenId)!.origin;
          const name = stages[doc.tipo] + " " + doc.numero;
          return <li key={doc.registroId} id={"execution-" + doc.registroId} tabIndex={-1}
            aria-label={name} className="purchase-pair">
            <div>
              <small>Fecha {doc.fecha}</small>
              <h4>{name}</h4>
              <strong className="inline-facts">
                <span>{doc.importe} {data.moneda}</span>{" "}
                {doc.cantidad && <span>{displayQuantity(doc.cantidad)} {data.unit}</span>}
              </strong>
              {doc.tipo === "orden" && <><small>Proveedor {doc.proveedor ?? "sin indicar"}</small> <small>Partida {
                data.partidas.find(p => p.partidaId === doc.partidaId)?.codigo ?? doc.partidaId ?? "sin indicar"
              }</small></>}
              <div><button className="link" onClick={() => focusOrigin(doc.origenId)}>
                Origen {parent ? stages[parent.tipo] + " " + parent.numero : "SC-" + data.solicitudId}
              </button></div>
              <details><summary>Datos de registro</summary>
                <small>Registro {doc.registroId}</small>
                <small>Usuario {doc.usuarioId} el {doc.creado}</small>
                <small>Referencia {doc.referenciaOperacion}</small>
              </details>
            </div>
            {actions(doc.registroId)}
          </li>;
        })}
      </ol>
    </section>
  </>;
}
