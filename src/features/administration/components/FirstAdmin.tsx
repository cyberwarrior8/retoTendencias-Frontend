import { SaveForLater, useFormDraft } from "../../../shared/ui/FormDraft";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { type Institution, type registry } from "../api/institutions";
import { temporaryError, type Confirmation, type Preview } from "../api/temporary";
import { TemporaryPassword } from "./TemporaryPassword";

type Props = {
  row: Institution;
  service: ReturnType<typeof registry>;
  done: (saved?: Institution) => void;
};

export function FirstAdmin({ row, service, done }: Props) {
  const reset = row.administrador?.estado === "pendiente";
  const copy = useFormDraft(["primer-administrador", row.tenantId], row.revision);
  const [nombre, setName] = useState(!reset && copy.saved?.nombre || "");
  const [correo, setEmail] = useState(!reset && copy.saved?.correo || "");
  const [busy, setBusy] = useState(false);
  const [preview, show] = useState<Preview>();
  const [error, fail] = useState("");
  const title = useRef<HTMLHeadingElement>(null);
  const action = useRef<HTMLButtonElement>(null);
  const alert = useRef<HTMLParagraphElement>(null);
  useEffect(() => { title.current?.focus(); }, []);
  useEffect(() => { if (error) alert.current?.focus(); }, [error]);

  async function prepare(event: FormEvent) {
    event.preventDefault();
    if (busy || preview) return;
    setBusy(true);
    fail("");
    try {
      show(await service.prepare(row, reset ? undefined : { nombre: nombre.trim(), correo: correo.trim() }));
    } catch (error) {
      fail(temporaryError(error));
    } finally {
      setBusy(false);
    }
  }

  async function submit(proof: Confirmation) {
    if (busy) return;
    show(undefined);
    setBusy(true);
    fail("");
    try {
      const saved = await service.confirm(row, proof);
      copy.forget();
      done(saved);
    } catch (error) {
      fail(temporaryError(error));
      setBusy(false);
    }
  }

  return <section className="surface institution-form" data-unsaved={!!(nombre || correo || preview)}>
    <h2 ref={title} tabIndex={-1}>{reset ? "Restablecer contraseña temporal" : "Crear primer administrador"}</h2>
    <p><strong>{row.nombre}</strong> ({row.codigo})</p>
    <p>{reset ? "Al confirmar, la contraseña temporal anterior dejará de funcionar."
      : "Tendrá acceso a toda la institución."}</p>
    {error && <p role="alert" className="error" ref={alert} tabIndex={-1}>{error}</p>}
    {busy && <p role="status">Procesando la solicitud…</p>}
    {!busy && !preview && <form onSubmit={prepare} autoComplete="off">
      {!reset && <div className="institution-fields">
        <label>Nombre de la persona
          <input value={nombre} onChange={e => setName(e.target.value)} required maxLength={150} />
        </label>
        <label>Correo electrónico
          <input type="email" placeholder="nombre@institucion.gob.do" value={correo} onChange={e => setEmail(e.target.value)} required maxLength={254} />
        </label>
      </div>}
      <p>Entrega la contraseña temporal directamente a la persona.</p>
      <div className="actions">
        <button type="button" onClick={() => done()}>Volver a instituciones</button>
        {!reset && <SaveForLater draft={copy} fields={{ nombre, correo }} leave={() => done()} />}
        <button type="submit" ref={action} className="primary">Generar contraseña temporal</button>
      </div>
    </form>}
    {preview && <>
      {!reset && <p>{nombre} ({correo})</p>}
      <TemporaryPassword preview={preview} label={reset ? "Confirmar restablecimiento" : "Crear administrador"}
        submit={submit} cancel={expired => {
          show(undefined);
          if (expired) fail("La vista previa caducó. Genera otra contraseña.");
          else requestAnimationFrame(() => action.current?.focus());
        }} />
    </>}
  </section>;
}
