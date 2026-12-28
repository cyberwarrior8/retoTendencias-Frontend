import type { ReactNode } from "react";
import type { Method, PurchaseRecord } from "../model/purchases";

type Props = {
  record: PurchaseRecord;
  methods?: Method[];
  children?: ReactNode;
};

export function PurchaseFile({ record, methods, children }: Props) {
  const { proceso: p, solicitud: s } = record;
  const method = methods?.find(m => m.codigo === p.modalidad);
  return <section className="surface purchase-file" aria-label={"Expediente " + p.expedienteId}>
    <div className="purchase-heading">
      <h2>Expediente {p.expedienteId}</h2>
      <span className="badge">{s ? "Solicitud generada" : "Pendiente de solicitud"}</span>
    </div>
    <div className="purchase-pair">
      <div>
        <strong>Proceso {p.numero}</strong>
        <small>Iniciado. Revisión {p.revision}</small><small>Modalidad {p.modalidad}{method && ` - ${method.nombre}`}</small>
        <small>Ejercicio {p.anio}, periodo {p.periodoId}</small>
        <small>Versión de origen {p.versionId} Grupo {p.grupoId}</small>
      </div>
      <div>
        <strong>{p.importe} {p.moneda}</strong>
        <small>Creación del expediente {p.creado}</small>
        <small>Referencia {p.referenciaOperacion}</small>
      </div>
    </div>
    {s && <div className="purchase-request">
      <strong>Solicitud {s.numero}</strong>
      <small>Creación {s.creada}</small>
      <small>Referencia {s.referenciaOperacion}</small>
    </div>}
    {children}
  </section>;
}
