"""GAP-08 · Acciones del administrador en una copia vacía del portal."""
from playwright.sync_api import expect


def button(page, text):
    return page.get_by_role("button", name=text, exact=True)


def field(page, text):
    return page.get_by_label(text, exact=True)


def combo(page, text):
    return page.get_by_role("combobox", name=text, exact=True)


def login(browser, origin, issuer, route, user, password):
    page = browser.new_page()
    page.set_default_timeout(10000)
    page.goto(origin + ("/plataforma" if user == "plataforma" else "/") + "#" + route)
    if user != "plataforma":
        field(page, "Institución").fill("GAP08")
        expect(page.get_by_text("Institución verificada", exact=True)).to_be_visible()
    field(page, "Usuario o correo electrónico").fill(user)
    button(page, "Iniciar sesión").click()
    page.locator("#password").wait_for()
    if not page.url.startswith(issuer + "/"):
        raise RuntimeError("Emisor de ensayo inesperado")
    if not page.locator("#username").is_visible():
        button(page, "Restart login").click()
    page.locator("#username").fill(user)
    page.locator("#password").fill(password)
    page.locator("#kc-login").click()
    expect(page.locator("header")).to_be_visible(timeout=15000)
    page.goto(origin + "/#" + route if user != "plataforma" else origin + "/plataforma#" + route)
    return page


def institution(page, year):
    button(page, "Nueva institución").click()
    field(page, "Código").fill("GAP08")
    field(page, "Nombre").fill("Institución de ensayo GAP08")
    field(page, "Dominio").fill("gap08.example.invalid")
    field(page, "Ejercicio fiscal").fill(year)
    with page.expect_response(lambda r: r.request.method == "POST" and r.url.endswith("/instituciones")) as saved:
        button(page, "Guardar cambios").click()
    if saved.value.status != 201:
        raise AssertionError(saved.value.json())
    return saved.value.json()["tenantId"]


def node(page, kind, parent=None, owner=None):
    name = "Ensayo " + kind
    button(page, "Nuevo nivel").click()
    combo(page, "Tipo").select_option(kind)
    field(page, "Código").fill("G-" + kind[:3].upper())
    field(page, "Nombre").fill(name)
    if parent:
        combo(page, "Nivel superior").select_option(parent)
    if owner:
        combo(page, "Responsable").select_option(str(owner))
    button(page, "Guardar cambios").click()
    expect(page.get_by_role("heading", name=name, exact=True)).to_be_focused()
    return page.locator("dd").first.inner_text()


def invite(page, role, email, department):
    button(page, "Invitar usuario").click()
    field(page, "Nombre").fill("Persona " + role)
    field(page, "Correo electrónico").fill(email)
    combo(page, "Departamento").select_option(department)
    with page.expect_response(lambda r: r.request.method == "POST" and r.url.endswith("/usuarios")) as saved:
        button(page, "Enviar invitación").click()
    expect(page.locator("dl")).to_contain_text("Invitación enviada")
    return saved.value.json()["id"]


def grant(page, role):
    page.reload()
    page.get_by_role("article", name="Persona " + role, exact=True).get_by_role("button").click()
    button(page, "Asignar rol y permisos").click()
    combo(page, "Rol").select_option(role)
    boxes = page.locator(".permission-set input")
    boxes.first.wait_for()
    for i in range(boxes.count()):
        boxes.nth(i).check()
    with page.expect_response(lambda r: r.request.method == "PUT" and r.url.endswith("/permisos")) as saved:
        button(page, "Guardar permisos").click()
    if saved.value.status != 200 or saved.value.json()["rol"] != role:
        raise AssertionError(saved.value.json())
    button(page, "Volver a usuarios").click()


def catalog(page):
    button(page, "Gestionar referencias").click()
    for family, code in [("unspsc", "14111507"), ("auxiliares", "211101"), ("unidades", "RES")]:
        combo(page, "Tipo de referencia").select_option(family)
        page.get_by_label("Código de referencia").fill(code)
        field(page, "Nombre de referencia").fill("Referencia " + code)
        button(page, "Guardar referencia").click()
        expect(button(page, "Editar referencia " + code)).to_be_enabled()
    button(page, "Volver a insumos").click()
    button(page, "Nuevo insumo").click()
    field(page, "Código del insumo").fill("PAPEL")
    field(page, "Nombre del insumo").fill("Resma de ensayo")
    for label, code in [("UNSPSC", "14111507"), ("Auxiliar presupuestario", "211101"), ("Unidad de medida", "RES")]:
        combo(page, label).select_option(code)
    field(page, "Precio de referencia").fill("12.50")
    button(page, "Guardar insumo").click()
    expect(button(page, "Editar PAPEL")).to_be_enabled()


def budget(page, department):
    dialog = page.get_by_role("dialog")
    types = ["Partida", "Programa", "Subprograma", "Actividad", "Proyecto", "Fondo", "Fuente", "Financiador"]
    for kind in types + ["Combinacion"]:
        button(page, "Gestionar clasificadores").click()
        combo(dialog, "Dimensión").select_option(kind.lower())
        if kind == "Combinacion":
            combo(dialog, "Auxiliar del catálogo").select_option("211101")
            for key in ("Partida", "Actividad", "Proyecto", "Fondo", "Fuente", "Financiador"):
                combo(dialog, key).select_option(index=1)
        else:
            field(dialog, "Código").fill("G8")
            field(dialog, "Nombre").fill(kind)
            if kind in ("Subprograma", "Actividad"):
                combo(dialog, types[types.index(kind)-1]).select_option(index=1)
        button(dialog, "Crear registro").click()
        expect(dialog).to_have_count(0)
    combo(page, "Departamento").select_option(department)
    for label, amount in [("Institución", "500"), ("Departamento", "200"),
                          ("Proyecto", "150"), ("Proyecto por fuente", "100")]:
        if label in ("Proyecto", "Proyecto por fuente"):
            combo(page, "Proyecto" if label == "Proyecto" else "Fuente de financiamiento").select_option(index=1)
        card = page.get_by_role("article", name=label, exact=True)
        button(card, "Crear techo").click()
        field(page, "Monto del techo (DOP)").fill(amount)
        button(page, "Guardar techo").click()
        expect(button(card, "Ajustar techo")).to_be_visible()
        expect(card).to_contain_text(amount + ".00")


def period(page, year):
    field(page, "Desde").fill(year + "-01-01")
    field(page, "Hasta").fill(year + "-12-31")
    button(page, "Crear periodo").click()
    button(page, "Abrir").click()
    button(page, "Confirmar").click()
    expect(page.get_by_role("article")).to_contain_text("Abierto")


def panel(page):
    expect(page.get_by_role("heading", name="Resultados del panel")).to_be_visible()
    values = page.locator(".panel-totals dd strong")
    for index, amount in enumerate(["100.00 DOP", "10.00 DOP", "-90.00 DOP", "15.00 DOP", "3"]):
        expect(values.nth(index)).to_have_text(amount)
