import { Badge } from "../../../shared/ui";
import { fileSize } from "../../../shared/lib/fileSize";
import { description, obsolete, type Entry } from "../model/documents";

type Props = { item: Entry; disabled: boolean; writable: boolean; upload: () => void; download: () => void };

const registered = new Intl.DateTimeFormat("es-DO", {
  year: "numeric", month: "short", day: "numeric", hour: "2-digit", minute: "2-digit",
  timeZone: "America/Santo_Domingo", timeZoneName: "short",
});

export function VersionRow({ item, disabled, writable, upload, download }: Props) {
  const version = item.version ? "Versión " + item.version : "Sin confirmar";
  const replacement = item.version && item.version === item.revisionActual;
  const stale = obsolete(item);
  const unavailable = item.estadoCarga === "incompleta" || item.estadoObjeto === "ausente" ||
    item.estadoObjeto === "no_disponible";
  const action = replacement ? "Nueva versión" : item.estadoCarga === "pendiente" ? "Completar carga"
    : item.estadoCarga === "incompleta" ? "Reiniciar carga" : item.estadoCarga === "por_confirmar" ? "Confirmar versión" : "";
  return <article className="document-row" aria-label={item.nombre + " " + version}>
    <div className="document-info">
      <strong>{item.nombre}</strong>
      <small>{version}{item.version && !replacement && ". Histórica"}</small><small>{fileSize(item.longitud)}</small>
      <small>Registro <time dateTime={item.registrada}>{registered.format(new Date(item.registrada))}</time></small>
      {item.version && <small>{item.vigencia === "vigente" ? "Vigente" : item.vigencia === "vencida" ? "Vencida" : "Vigencia futura"}
        {item.vigenteDesde && " desde " + item.vigenteDesde}{item.vigenteHasta && " hasta " + item.vigenteHasta}</small>}
      <details>
        <summary>Datos de la carga</summary>
        <small>Documento {item.documentoId}</small>
        <small>Registro exacto {item.registrada}</small>
        <small>Referencia {item.referenciaOperacion}</small>
        <small>SHA-256 {item.sha256}</small>
        {item.confirmada && <small>Confirmación {item.confirmada}</small>}
        {!item.version && <small>Versión de partida {item.revisionEsperada}, actual {item.revisionActual}</small>}
      </details>
    </div>
    <div>
      <Badge tone={item.descargable ? "positive" : unavailable ? "blocked" : "pending"}>{description(item)}</Badge>
      {stale ? <small>Ya se confirmó otra versión. Revisa el historial.</small>
        : item.estadoCarga === "transfiriendo" ? <small>Actualiza el historial. Si persiste, comunica la referencia a soporte.</small>
        : item.estadoCarga === "incompleta" ? <small>Sin recibo del almacén. Conserva la referencia para revisión.</small>
        : item.estadoObjeto === "ausente" ? <small>Solicita una revisión de esta versión.</small>
        : item.estadoObjeto === "no_disponible" && <small>Vuelve a consultar más tarde.</small>}
    </div>
    <div className="document-buttons">
      {item.descargable && <button disabled={disabled} onClick={download}>Descargar versión {item.version}</button>}
      {writable && !stale && action && <button disabled={disabled} onClick={upload}>{action}</button>}
    </div>
  </article>;
}
