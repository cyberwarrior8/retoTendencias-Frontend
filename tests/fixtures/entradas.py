"""RF-001. Entradas separadas con el proveedor y el directorio de ensayo."""
import os
from portal_compras import PortalCompras
from test_cabeceras import EscenarioBorrador


class Entradas(EscenarioBorrador):
    origin = "http://localhost:5207"
    server_config = {"Oidc__Origin": origin}
    browser = PortalCompras.browser

    def configure(self, realm, passwords):
        super().configure(realm, passwords)
        self.keys = {k: v for k, v in passwords.items() if k != "OIDC_USERS"}
        client = next(c for c in realm["clients"] if c["clientId"] == "pacc-spa")
        client["redirectUris"].append(self.origin + "/*")
        client["webOrigins"].append(self.origin)
        client["attributes"]["post.logout.redirect.uris"] = self.origin + "/*"

    def prepare(self, db, issuer):
        self.issuer = issuer


if __name__ == "__main__":
    os.environ["PACC_GATEWAY"] = "1"
    case = Entradas()
    case.cierre_sesion = True
    case.ejecutar("039_acceso", lambda db: case.browser(".spec.ts", PACC_ENTRADAS=1))
