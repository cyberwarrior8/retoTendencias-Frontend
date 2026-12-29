"""GAP-08 · Acciones del administrador en una copia vacía del portal."""
from pathlib import Path
import re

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
    page.locator("#password").wait_for()
    if not page.url.startswith(issuer + "/"):
        raise RuntimeError("Emisor de ensayo inesperado")
    if user != "plataforma":
        field(page, "Institución").fill("GAP08")
        expect(page.locator("#verified")).to_be_visible()
    field(page, "Usuario o correo electrónico").fill(user)
    field(page, "Contraseña").fill(password)
    button(page, "Iniciar sesión").click()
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
    detail = page.locator(".org-detail")
    detail.locator(".support-refs summary").click()
    return detail.locator(".reference bdi").first.inner_text()


def preview(page):
    button(page, "Generar contraseña temporal").click()
    button(page, "Mostrar").click()
    temporary = page.locator(".temporary code").inner_text()
    button(page, "Ocultar").click()
    field(page, "He guardado la contraseña temporal").check()
    return temporary


def first_admin(page, email):
    row = page.get_by_role("article", name="Institución de ensayo GAP08")
    button(row, "Crear primer administrador").click()
    field(page, "Nombre de la persona").fill("Marina López")
    field(page, "Correo electrónico").fill(email)
    temporary = preview(page)
    button(page, "Crear administrador").click()
    expect(row).to_contain_text("Pendiente de activación")
    return temporary


def create_user(page, role, email, department):
    button(page, "Crear usuario").click()
    nombres = {"director": "Andrés Ortiz", "planificador": "Inés Lara", "presupuesto": "Lola Peña",
               "autoridad": "Marcos Vidal", "compras": "Adela Cruz"}
    field(page, "Nombre de la persona").fill(nombres[role])
    field(page, "Correo electrónico").fill(email)
    combo(page, "Departamento").select_option(department)
    combo(page, "Rol inicial").select_option(role)
    boxes = page.locator(".permission-set input")
    boxes.first.wait_for()
    for i in range(boxes.count()):
        boxes.nth(i).check()
    temporary = preview(page)
    with page.expect_response(lambda r: r.request.method == "POST" and r.url.endswith("/usuarios")) as saved:
        button(page, "Confirmar creación").click()
    expect(page.locator("dl")).to_contain_text("Pendiente de cambio de contraseña")
    invited = saved.value.json()
    if invited["rol"] != "sin_rol" or invited["permisos"] or invited["accesoInicial"]["rol"] != role:
        raise AssertionError("El alta no separa el acceso inicial del efectivo")
    expect(page.locator("dl")).to_contain_text("Permisos al activar")
    button(page, "Volver a usuarios").click()
    return invited["id"], temporary


def catalog(page):
    button(page, "Categoría de compra (UNSPSC)").click()
    for family, code, name in [
        ("unspsc", "14111507", "Papel de impresión"),
        ("unspsc", "44103103", "Tóner para impresoras"),
        ("unspsc", "44121704", "Bolígrafos"),
        ("unspsc", "43211503", "Computadoras portátiles"),
        ("auxiliares", "211101", "Útiles de oficina"),
        ("auxiliares", "211102", "Consumibles de impresión"),
        ("auxiliares", "261301", "Equipo informático"),
        ("unidades", "RES", "Resma"),
        ("unidades", "UND", "Unidad"),
        ("unidades", "CAJ", "Caja"),
    ]:
        combo(page, "Tipo de referencia").select_option(family)
        page.get_by_label("Código de referencia").fill(code)
        field(page, "Nombre de referencia").fill(name)
        button(page, "Guardar referencia").click()
        expect(button(page, "Editar referencia " + code)).to_be_enabled()
    button(page, "Volver a insumos").click()
    button(page, "Nuevo insumo").click()
    field(page, "Código del insumo").fill("PAPEL")
    field(page, "Nombre del insumo").fill("Resma de ensayo")
    for label, code in [("Categoría de compra (UNSPSC)", "14111507"), ("Auxiliar presupuestario", "211101"), ("Unidad de medida", "RES")]:
        combo(page, label).select_option(code)
    field(page, "Precio de referencia").fill("12.50")
    field(page, "Vigente desde").fill("2000-01-01")
    button(page, "Guardar insumo").click()
    expect(button(page, "Editar PAPEL")).to_be_enabled()
    button(page, "Importar archivo").click()
    page.get_by_label("Archivo CSV o XLSX").set_input_files(Path(__file__).with_name("muestra-insumos-gap08.csv"))
    button(page, "Validar e importar").click()
    expect(page.get_by_text("Operación confirmada. 3 filas aplicadas")).to_be_visible()


def check_picker(page):
    dialog = page.get_by_role("dialog", name="Insumos vigentes")
    choices = dialog.locator(".line-choice")
    expect(choices).to_have_count(3)
    for code, value in [("PAPEL", "12.50 DOP"), ("INS-0002", "45.00 DOP"), ("INS-0006", "3.35 DOP")]:
        expect(choices.filter(has_text=code)).to_contain_text(value)
    search = dialog.get_by_label("Nombre o código")
    for text, code in [("negro", "INS-0002"), ("INS-0006", "INS-0006"), ("INS-0003", None)]:
        search.fill(text)
        button(dialog, "Buscar").click()
        if code:
            expect(choices).to_have_count(1)
            expect(choices).to_contain_text(code)
        else:
            expect(dialog.get_by_role("status")).to_contain_text("0 resultados")
            expect(choices).to_have_count(0)
    print("DOC-02-01 · tres insumos vigentes. Búsqueda parcial, código y vigencia futura verificados")


def first_item(page, path, item):
    """Reabrir el único borrador del nuevo ejercicio y comprobar el detalle de solo lectura."""
    def open_detail():
        page.reload()
        with page.expect_response(lambda r: r.request.method == "GET" and r.url.endswith(path + "/lineas")) as get:
            button(page, "Detalle trimestral").click()
        if get.value.status != 200:
            raise AssertionError(get.value.status)

    def derived():
        codes = page.locator("fieldset .line-codes")
        expect(codes.locator("dd")).to_have_text([
            "Papel de impresión (14111507)", "Resma (RES)", "Útiles de oficina (211101)", "1"
        ])
        expect(codes.locator("input, textarea, select, [contenteditable=true]")).to_have_count(0)

    open_detail()
    button(page, "Agregar línea").click()
    check_picker(page)
    page.get_by_label("Nombre o código").fill(item["codigoInsumo"])
    button(page, "Buscar").click()
    page.get_by_role("button", name=re.compile(r"^PAPEL\b")).click()
    derived()
    field(page, "Rubro").fill(item["rubro"])
    page.get_by_label("Precio unitario").fill(item["precioUnitario"])
    field(page, "Descripción técnica").fill(item["descripcionTecnica"])
    for quarter in range(1, 5):
        field(page, f"Cantidad T{quarter}").fill(item[f"cantidadT{quarter}"])
    with page.expect_response(lambda r: r.request.method == "PUT" and r.url.endswith(path + "/lineas")) as put:
        button(page, "Guardar detalle").click()
    if put.value.status != 200:
        raise AssertionError(put.value.status)
    expect(page.locator("#line-feedback")).to_contain_text("Detalle guardado. Revisión 2.")
    open_detail()
    derived()
    expect(page.locator("fieldset h3")).to_contain_text("PAPEL")
    print("GAP-03 · primer insumo del catálogo conservado tras recargar con UNSPSC, auxiliar y unidad")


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
                          ("Proyecto", "150"), ("Participación del departamento", "120"), ("Proyecto por fuente", "100")]:
        if label in ("Proyecto", "Proyecto por fuente"):
            combo(page, "Proyecto" if label == "Proyecto" else "Fuente de financiamiento").select_option(index=1)
        card = page.get_by_role("article", name=label, exact=True)
        button(card, "Crear techo").click()
        field(page, "Monto del techo (DOP)").fill(amount)
        button(page, "Guardar techo").click()
        expect(button(card, "Ajustar techo")).to_be_visible()
        expect(card).to_contain_text(amount + ".00")


def prepare(page, year):
    button(page, "Preparar ejercicio").click()
    with page.expect_response(lambda r: r.request.method == "POST" and r.url.endswith("/ejercicios")) as saved:
        button(page, "Confirmar preparación").click()
    if saved.value.status != 200:
        raise AssertionError(saved.value.status)
    row = page.get_by_role("article")
    expect(row).to_contain_text(f"Vigente {year} DOP")
    expect(row).to_contain_text(f"Preparado {year + 1} DOP")
    return next(e["ejercicioId"] for e in saved.value.json()["ejercicios"] if e["anio"] == year + 1)


def advance_window(page, eid, today):
    combo(page, "Ejercicio fiscal").select_option(str(eid))
    field(page, "Desde").fill(min(today, today.replace(month=12, day=20)).isoformat())
    field(page, "Hasta").fill(f"{today.year + 1}-01-15")
    button(page, "Crear periodo").click()
    expect(page.get_by_role("article")).to_contain_text("Abierto")


def period(page, year):
    field(page, "Desde").fill(year + "-01-01")
    field(page, "Hasta").fill(year + "-12-31")
    button(page, "Crear periodo").click()
    expect(page.get_by_role("article")).to_contain_text("Abierto")


def parallel_drafts(page, current, upcoming, area):
    def open_form(row):
        page.get_by_role("link", name="Periodos", exact=True).click()
        combo(page, "Ejercicio fiscal").select_option(str(row["ejercicioId"]))
        button(page, "Ver en requerimientos").click()
        button(page, "Nuevo requerimiento").click()
        expect(combo(page, "Ejercicio fiscal")).to_have_value(str(row["ejercicioId"]))
        expect(combo(page, "Periodo")).to_have_value(str(row["periodoId"]))

    open_form(current)
    combo(page, "Área").select_option(str(area))
    button(page, "Guardar para después").click()
    open_form(upcoming)
    expect(combo(page, "Área")).to_have_value("")
    combo(page, "Proyecto").select_option(index=1)
    project = combo(page, "Proyecto").input_value()
    if not project:
        raise AssertionError("Falta un proyecto del ejercicio preparado")
    button(page, "Guardar para después").click()
    page.reload()
    open_form(current)
    expect(combo(page, "Área")).to_have_value(str(area))
    combo(page, "Área").select_option("")
    combo(page, "Ejercicio fiscal").select_option(str(upcoming["ejercicioId"]))
    expect(combo(page, "Periodo")).to_have_value(str(upcoming["periodoId"]))
    expect(combo(page, "Proyecto")).to_have_value(project)
    expect(combo(page, "Área")).to_have_value("")
    warnings = []

    def stay(prompt):
        warnings.append(prompt.message)
        prompt.dismiss()

    for action in ("Volver a borradores", "Guardar para después", "Guardar borrador"):
        page.once("dialog", stay)
        button(page, action).click()
        expect(combo(page, "Proyecto")).to_have_value(project)
    if len(warnings) != 3 or any("otro periodo" not in warning for warning in warnings):
        raise AssertionError("Falta avisar de cambios pendientes en otro periodo")
    combo(page, "Ejercicio fiscal").select_option(str(current["ejercicioId"]))
    expect(combo(page, "Periodo")).to_have_value(str(current["periodoId"]))
    expect(combo(page, "Área")).to_have_value("")
    combo(page, "Área").select_option(str(area))
    expect(combo(page, "Área")).to_have_value(str(area))
    expect(combo(page, "Proyecto")).to_have_value("")
    button(page, "Eliminar copia de esta sesión").click()
    combo(page, "Área").select_option("")
    button(page, "Volver a borradores").click()
    open_form(upcoming)
    expect(combo(page, "Proyecto")).to_have_value(project)
    expect(combo(page, "Área")).to_have_value("")


def panel(page):
    expect(page.get_by_role("heading", name="Resultados del panel")).to_be_visible()
    values = page.locator(".panel-totals dd strong")
    for index, amount in enumerate(["100.00 DOP", "10.00 DOP", "-90.00 DOP", "15.00 DOP", "3", "75.00 DOP"]):
        expect(values.nth(index)).to_have_text(amount)
