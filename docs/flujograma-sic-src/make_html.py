# -*- coding: utf-8 -*-
import html, importlib.util, os, sys
HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.abspath(os.path.join(HERE, ".."))
spec = importlib.util.spec_from_file_location("build", os.path.join(HERE, "build.py")); b = importlib.util.module_from_spec(spec); spec.loader.exec_module(b)
assert not b.run_checks(), "hay problemas de layout"
svg = b.build_svg()
e = html.escape

ROWS = [
 ("1", "Emisión de la SIC", "Pendiente del jefe (si emite un operativo) · Enviada (si emite un jefe, Compras, Gerencia o admin)",
  "Operativo o jefe de área (Pañol no emite: solo recibe)", "Asunto, proyecto, ítem de la obra (opcional: solo si el proyecto tiene plan, cargado por Ingeniería desde Primavera en el módulo Obras), fecha límite y artículos (cantidad, especificaciones, link). Archivo de referencia por artículo (opcional). Marca de certificado de calidad por artículo.",
  "Al jefe del área, o directo a Compras si no emite un operativo."),
 ("2", "Decisión del jefe", "Pendiente del jefe → Enviada · En observación · Rechazada por el jefe",
  "Cualquier jefe del área de la SIC (y admin)", "Aprobar, pedir corrección o rechazar la SIC entera, o revisar artículo por artículo (aprobar, observar o rechazar cada uno). El comentario es obligatorio al corregir o rechazar.",
  "Aprueba: pasa a Compras. Corrección: vuelve al operativo, que edita y reenvía (vuelve a pasar por el jefe). Rechazo: si fue un error, el jefe lo reabre con motivo y vuelve a su bandeja. Por artículo: los aprobados siguen; los observados pasan a una SIC nueva vinculada, que vuelve al operativo; los rechazados quedan tachados y no se compran."),
 ("3", "Revisión de Compras", "Enviada → En cotización · En observación · Rechazada por Compras · Aprobada",
  "Compras", "Aceptar (pasa a cotización), pedir corrección o rechazar, con comentario. También puede adjudicar ahí mismo, sin pasar por cotización (mismo editor del paso 4).",
  "Aceptar: cotización. Adjudicar: sigue las reglas del paso 4. Corrección: vuelve al operativo, que reenvía al jefe (si la emitió un jefe, vuelve a Compras). Rechazo: si fue un error, Compras lo reabre con motivo (vuelve a Enviada). Compras también puede revisar artículo por artículo, con la misma regla: los observados pasan a una SIC nueva y los rechazados no se compran."),
 ("4", "Adjudicación", "En cotización (o Enviada) → Pendiente de validación técnica · Pendiente Gerencia · Aprobada",
  "Compras", "Adjudicación en un solo paso: una OC por proveedor, cada una con su modalidad (cotización, cuenta corriente o compra directa), sus artículos (se reparten en la tabla de artículos; un artículo en una sola OC) y su monto (obligatorio salvo en cuenta corriente, que lo carga después; proveedor opcional solo en compra directa). Una SIC puede mezclar modalidades. El total de la SIC es la suma de las OC con monto. Cotizaciones y comparación de precios: opcionales. Antes de adjudicar, Compras puede corregir cantidad, descripción y especificaciones de los artículos, con motivo: queda en el historial (valor anterior y nuevo) y avisa a quien emitió y al jefe del área por el chat de la SIC (si ya adjudicó, primero rehace la adjudicación). Montos y cotizaciones los ven solo Compras, Gerencia, admin, el jefe del área y quien tenga el permiso «Ver todas las SIC» (solo lectura).",
  "La SIC toma el camino más exigente de sus OC: con alguna OC por cotización, validación técnica; si no, compra directa compara el total con el tope de Gerencia (USD: siempre Gerencia); todo cuenta corriente: aprobada."),
 ("5", "Validación técnica", "Pendiente de validación → Aprobada · Pendiente Gerencia · En cotización",
  "Quien emitió la SIC o un jefe de su área (y admin)", "Aprobar o pedir corrección, con comentario. Al operativo solicitante se le muestran la cotización y el monto solo en este paso.",
  "Si el total de la SIC (suma de las OC) supera el tope de Gerencia ($500.000, configurable): Gerencia; en USD, siempre. Si no: aprobada. Corrección: vuelve a cotizar."),
 ("6", "Decisión de Gerencia", "Pendiente Gerencia → Aprobada · En cotización · Rechazada por Gerencia",
  "Gerencia (y admin)", "Aprobar, devolver a Compras para que corrija (comentario obligatorio) o rechazar la SIC completa. Ve el detalle por OC: proveedor y monto.",
  "Aprueba: orden de compra. Devuelve: vuelve a cotización con la adjudicación como borrador. Rechazo: si fue un error, Gerencia lo reabre con motivo."),
 ("7", "Órdenes de compra", "Aprobada → Orden emitida (con la primera OC emitida)",
  "Compras", "Una OC por proveedor, que se emiten de a una: número y archivo de cada una (opcionales) y casilla 'Es un servicio' por OC (no pasa por Pañol). Una OC sin proveedor (anterior a este cambio) lo pide al emitir; en compra directa sigue siendo opcional. Hasta emitir la primera, Compras puede rehacer la adjudicación, también mientras espera la validación o a Gerencia (vuelve a cotización y se repiten las aprobaciones). Con la OC emitida y sin recepción, Compras puede corregir su número o reemplazar el PDF (queda en el historial).",
  "Cada OC emitida se recibe por separado. Bienes: Pañol recibe (o Compras). Servicios: recibe Compras."),
 ("8", "Recepción", "Orden emitida → Recibida (si es parcial, sigue abierta hasta que llega el resto o Compras registra el faltante)",
  "Pañol (bienes, para cualquier área) o Compras (cualquier compra: es quien recibe los servicios y cierra el circuito si Pañol no recibe) y admin", "Por cada OC emitida: remito (obligatorio; en un servicio, remito o conformidad) y cantidad recibida por artículo; el servicio se da por recibido completo. No se reciben artículos de una OC sin emitir. Compras puede subir además la factura de la OC. Pañol ve el proveedor de cada OC, pero no montos ni facturas.",
  "La SIC pasa a recibida cuando llegó lo de todas las OC. Compras: cierre."),
 ("9", "Cierre", "Recibida → Cerrada",
  "Compras", "Factura de cada OC de la que llegó algo (obligatoria). OC de cuenta corriente: su monto sin IVA (se carga con la OC emitida), sin factura obligatoria.",
  "Final correcto. En cuenta corriente: después, liquidación mensual (todavía no desarrollada)."),
 ("—", "Edición por el emisor", "Pendiente del jefe o Enviada (el estado no cambia)",
  "Quien emitió la SIC (y admin), hasta que Compras la acepta", "Corregir asunto, proyecto, ítem de la obra, fecha, artículos y archivos de referencia, con confirmación antes de guardar. Antes de enviar, la SIC también pide confirmación.",
  "Queda en el recorrido como edición y el jefe o Compras vuelven a ver el aviso. El jefe no vuelve a aprobar."),
 ("—", "Anulación", "Cualquier estado sin nada recibido → Anulada",
  "Quien emitió la SIC, hasta que Compras la acepta · Compras, salvo si está cerrada o ya se recibió algo", "Motivo obligatorio (queda en el historial). Se anulan también sus OC pendientes o emitidas. Si ya llegó algo, no se anula: se carga el faltante de lo que no va a llegar y se cierra con lo recibido.",
  "Final."),
 ("—", "Reabrir un rechazo", "Rechazada → Pendiente del jefe · Enviada · Pendiente Gerencia (según quién rechazó)",
  "El mismo rol que rechazó (jefe del área, Compras o Gerencia) y admin", "Motivo obligatorio. Vuelven a quedar activos los artículos rechazados en esa revisión.",
  "Vuelve a la bandeja de quien rechazó, que decide de nuevo."),
 ("—", "Anular una OC", "Orden emitida (sigue igual) · En cotización si era la única OC activa",
  "Compras (y admin)", "OC emitida de la que no llegó nada (el proveedor desaparece o no cumple). Motivo obligatorio; el monto aprobado queda guardado y sus artículos quedan por re-adjudicar.",
  "Si era la única OC, la SIC vuelve a cotización y repite el circuito. Si hay otras en curso, Compras re-adjudica esos artículos en una OC nueva que pasa su propia validación técnica y, si el total supera lo aprobado y el tope, Gerencia; las demás OC se siguen recibiendo."),
 ("—", "Firmas de una OC nueva (re-adjudicación)", "Orden emitida (sigue igual): la OC nueva pasa por Por validar → Por aprobar → Pendiente de emitir",
  "Compras re-adjudica · quien emitió la SIC o un jefe de su área valida · Gerencia aprueba (y admin)", "Solo con otras OC en curso. Cotización: validación técnica (el solicitante ve monto y cotización de esa OC). Pasa a Gerencia si el nuevo total supera lo aprobado y además la regla normal lo pide (USD o encima del tope). Lo que Gerencia aprueba pasa a ser el nuevo monto aprobado.",
  "Aprobada: Compras la emite como cualquier OC. Rechazada (validación o Gerencia): los artículos vuelven a quedar por re-adjudicar; si no queda ninguna OC activa, la SIC vuelve a cotización. Las demás OC se siguen recibiendo."),
 ("—", "Corregir una recepción", "Orden emitida o Recibida (puede volver a Orden emitida)",
  "Compras (y admin), antes del cierre", "Bajar una cantidad recibida que se cargó de más o en el artículo equivocado. Motivo obligatorio; queda la cantidad anterior y la nueva.",
  "Si vuelve a faltar algo, la OC y la SIC esperan la recepción."),
 ("—", "Devolución al proveedor", "Orden emitida o Recibida → Orden emitida (con reposición) · Recibida o Anulada (sin reposición)",
  "Compras (y admin), antes del cierre", "Producto roto o defectuoso: cantidad devuelta por artículo y motivo. Con reposición, lo devuelto vuelve a quedar pendiente. Sin reposición, pasa a faltante con un monto igual o menor por OC. No aplica a servicios.",
  "Si se devolvió todo sin reposición, la SIC se anula. Después del cierre, el reclamo va en una SIC nueva."),
 ("—", "Faltante del proveedor", "Aprobada u Orden emitida (sigue igual) → Recibida si ya no queda nada por llegar",
  "Compras (y admin)", "Cantidad que no se entrega por artículo, nuevo monto de cada OC con faltante (igual o menor: no vuelve a Gerencia; el monto aprobado de la OC y de la SIC queda guardado) y casilla para pedir lo que falta en una SIC nueva. Si no se entrega nada, se anula. No aplica a servicios.",
  "Queda en el recorrido sin montos. La SIC nueva, vinculada, arranca en Compras (Enviada) para cotizar con otro proveedor."),
 ("—", "Cambio de ítem de obra", "Cualquier estado (el estado no cambia)",
  "Compras, Ingeniería y admin · quien emitió la SIC, hasta que Compras la acepta", "Elegir otro ítem del plan de la obra o dejarla como General del proyecto.",
  "Queda en el historial de la SIC. No dispara avisos ni cambia el circuito."),
 ("—", "Consultas (chat de la SIC)", "Cualquier estado (el estado no cambia) · solo lectura con la SIC cerrada, anulada o rechazada",
  "Todos los que pueden ver la SIC: quien la emitió, su área, Compras, Gerencia, Pañol (con OC emitida), «Ver todas las SIC» y admin", "Mensajes de texto (hasta 2000 caracteres) que llegan en vivo. No se editan ni se borran. Los leen todos los que ven la SIC, por eso no se escriben montos.",
  "Avisa en la campana («Consulta nueva») a quien emitió la SIC, al jefe de su área, a Compras y a quien ya escribió en ella. No cambia el circuito."),
]
rows_html = "".join(f"<tr><td class='n'>{e(a)}</td><td><b>{e(t)}</b></td><td>{e(es)}</td><td>{e(w)}</td><td>{e(d)}</td><td>{e(nx)}</td></tr>" for a, t, es, w, d, nx in ROWS)

HTML = f"""<!doctype html>
<html lang="es"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Flujo completo de una SIC · Sistema de Compras</title>
<style>
  :root {{ --ink:#1B2631; --muted:#55616C; --line:#D5DBE1; --bg:#F4F6F8; }}
  * {{ box-sizing: border-box; }}
  body {{ margin:0; font-family:{b.FONT}; color:var(--ink); background:var(--bg); }}
  header.bar {{ position:sticky; top:0; z-index:5; display:flex; flex-wrap:wrap; gap:10px 18px; align-items:center;
    padding:10px 20px; background:#fff; border-bottom:1px solid var(--line); }}
  header.bar h1 {{ font-size:17px; margin:0 12px 0 0; font-weight:700; }}
  .group {{ display:flex; gap:6px; align-items:center; }}
  .group > span {{ font-size:12px; color:var(--muted); text-transform:uppercase; letter-spacing:.06em; margin-right:2px; }}
  button.t {{ font:inherit; font-size:13px; padding:6px 11px; border:1px solid #B9C2CB; background:#fff; border-radius:8px; cursor:pointer; color:var(--ink); }}
  button.t[aria-pressed="true"] {{ background:#1B2631; color:#fff; border-color:#1B2631; }}
  button.t:hover {{ border-color:#1B2631; }}
  #viewport {{ overflow:auto; height:calc(100vh - 118px); background:#fff; cursor:grab; }}
  #viewport.drag {{ cursor:grabbing; user-select:none; }}
  #flow {{ display:block; }}
  section.resumen {{ padding:28px 24px 60px; max-width:1500px; margin:0 auto; }}
  section.resumen h2 {{ font-size:22px; margin:0 0 6px; }}
  section.resumen p.lead {{ color:var(--muted); margin:0 0 16px; font-size:14px; }}
  table {{ width:100%; border-collapse:collapse; background:#fff; font-size:13px; line-height:1.4; }}
  th, td {{ border:1px solid var(--line); padding:8px 10px; vertical-align:top; text-align:left; }}
  th {{ background:#EEF1F4; font-size:12px; text-transform:uppercase; letter-spacing:.04em; color:#3a4651; }}
  td.n {{ text-align:center; width:34px; font-weight:700; }}
  .hide-files #layer-files, .hide-notif #layer-notif, .hide-rules #layer-rules {{ display:none; }}
  .hint {{ font-size:12px; color:var(--muted); }}
  @page {{ size: A3 landscape; margin: 7mm; }}
  @media print {{
    body {{ background:#fff; }}
    header.bar, .hint {{ display:none !important; }}
    #viewport {{ overflow:visible; height:auto; cursor:auto; }}
    #flow {{ width:100% !important; height:auto !important; display:block; }}
    #layer-files, #layer-notif, #layer-rules {{ display:inline !important; }}
    section.resumen {{ page-break-before:always; padding:0; max-width:none; }}
    table {{ font-size:11.5px; }}
    tr {{ page-break-inside:avoid; }}
  }}
</style></head>
<body>
<header class="bar">
  <h1>Flujo completo de una SIC</h1>
  <div class="group"><span>Capas</span>
    <button class="t" data-layer="files" aria-pressed="true">Archivos</button>
    <button class="t" data-layer="notif" aria-pressed="true">Avisos</button>
    <button class="t" data-layer="rules" aria-pressed="true">Reglas</button>
  </div>
  <div class="group"><span>Zoom</span>
    <button class="t" id="zout" aria-label="Alejar">−</button>
    <button class="t" id="zin" aria-label="Acercar">+</button>
    <button class="t" id="zfit">Ajustar al ancho</button>
    <button class="t" id="z100">100%</button>
  </div>
  <div class="group"><button class="t" id="print">Imprimir o guardar PDF (A3)</button></div>
  <span class="hint">Arrastrá para moverte · Ctrl + rueda para el zoom</span>
</header>
<div id="viewport">{svg}</div>
<section class="resumen">
  <h2>Resumen paso a paso</h2>
  <p class="lead">Qué estado tiene la SIC, quién actúa, qué se carga y a dónde va después. Versión del 17 de diciembre de 2026.</p>
  <table>
    <thead><tr><th>#</th><th>Paso</th><th>Estado</th><th>Quién actúa</th><th>Qué se carga</th><th>A dónde va después</th></tr></thead>
    <tbody>{rows_html}</tbody>
  </table>
</section>
<script>
(function() {{
  var svg = document.getElementById('flow'), vp = document.getElementById('viewport');
  var BASE = {b.W}, zoom = 1;
  function apply() {{ svg.style.width = (BASE * zoom) + 'px'; svg.style.height = (BASE * zoom * {b.H} / {b.W}) + 'px'; }}
  function fit() {{ zoom = Math.max(0.2, (vp.clientWidth - 2) / BASE); apply(); vp.scrollLeft = 0; vp.scrollTop = 0; }}
  function setZoom(z, cx, cy) {{
    var old = zoom; zoom = Math.min(2.5, Math.max(0.2, z)); apply();
    var r = zoom / old; vp.scrollLeft = (vp.scrollLeft + cx) * r - cx; vp.scrollTop = (vp.scrollTop + cy) * r - cy;
  }}
  document.getElementById('zin').onclick = function() {{ setZoom(zoom * 1.25, vp.clientWidth / 2, vp.clientHeight / 2); }};
  document.getElementById('zout').onclick = function() {{ setZoom(zoom / 1.25, vp.clientWidth / 2, vp.clientHeight / 2); }};
  document.getElementById('zfit').onclick = fit;
  document.getElementById('z100').onclick = function() {{ setZoom(1, vp.clientWidth / 2, vp.clientHeight / 2); }};
  document.getElementById('print').onclick = function() {{ window.print(); }};
  vp.addEventListener('wheel', function(ev) {{
    if (!ev.ctrlKey) return;
    ev.preventDefault();
    var rect = vp.getBoundingClientRect();
    setZoom(zoom * (ev.deltaY < 0 ? 1.1 : 1 / 1.1), ev.clientX - rect.left, ev.clientY - rect.top);
  }}, {{ passive: false }});
  var drag = null;
  vp.addEventListener('mousedown', function(ev) {{ drag = {{ x: ev.clientX, y: ev.clientY, l: vp.scrollLeft, t: vp.scrollTop }}; vp.classList.add('drag'); }});
  window.addEventListener('mouseup', function() {{ drag = null; vp.classList.remove('drag'); }});
  window.addEventListener('mousemove', function(ev) {{ if (!drag) return; vp.scrollLeft = drag.l - (ev.clientX - drag.x); vp.scrollTop = drag.t - (ev.clientY - drag.y); }});
  document.querySelectorAll('button[data-layer]').forEach(function(btn) {{
    btn.onclick = function() {{
      var on = btn.getAttribute('aria-pressed') === 'true';
      btn.setAttribute('aria-pressed', on ? 'false' : 'true');
      document.body.classList.toggle('hide-' + btn.dataset.layer, on);
    }};
  }});
  window.addEventListener('resize', fit);
  fit();
}})();
</script>
</body></html>"""
open(os.path.join(OUT, "flujograma-sic.html"), "w").write(HTML)
open(os.path.join(OUT, "flujograma-sic.svg"), "w").write(svg)
print("ok", len(HTML))
