-- Solo en la base efímera de QA-02-01. Retener el bloqueo de cierre hasta que
-- el guardado de líneas esté esperando a esta transacción en PostgreSQL.
CREATE TABLE pacc.qa_cierre (espera_confirmada boolean NOT NULL);

CREATE FUNCTION pacc.qa_esperar_captura() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
    limite timestamptz := clock_timestamp() + interval '18 seconds';
BEGIN
    PERFORM pg_advisory_xact_lock(202, 201);
    LOOP
        PERFORM pg_stat_clear_snapshot();
        IF EXISTS (SELECT FROM pg_stat_activity WHERE datname=current_database()
            AND usename='pacc_app' AND pg_backend_pid()=ANY(pg_blocking_pids(pid))) THEN
            INSERT INTO pacc.qa_cierre VALUES (true);
            RETURN NEW;
        END IF;
        IF clock_timestamp() >= limite THEN
            RAISE EXCEPTION 'El cierre y la captura no se solaparon';
        END IF;
        PERFORM pg_sleep(0.02);
    END LOOP;
END $$;

CREATE TRIGGER qa_esperar_captura AFTER UPDATE OF estado ON pacc.periodo
    FOR EACH ROW WHEN (NEW.tenant_id=101 AND NEW.estado='suspendido')
    EXECUTE FUNCTION pacc.qa_esperar_captura();
