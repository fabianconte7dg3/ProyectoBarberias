# Mockup: modo móvil del panel (staff / administración)

`index.html` se abre con doble clic; no tiene dependencias ni llamadas de red. Los botones de arriba cambian de pantalla (`#agenda`, `#cobrar`, `#ficha`, `#confirmar`) y alternan veterinaria / barbería. Datos ficticios. Es una propuesta: no hay cambios en `apps/`.

## Qué se simplificó respecto a escritorio

- **Hoy** reúne «Mi silla / Mi turno» y la agenda: atención en curso, lo que sigue y lo atendido (plegado). Sin parrilla, filtros por profesional, leyenda, cifras del día, «Mi desempeño» ni venta de mostrador.
- **Cobrar** está fijo abajo en Hoy, sin menú ⋮. En el cobro, propina y efectivo se eligen con un toque; productos, factura y nota clínica van plegados. El botón dice cuánto y con qué método, o qué falta.
- **Ficha**: alergias y última consulta primero; una sola acción principal. Vacuna, desparasitación, peso, receta y carnet pasan a «Más».
- **Confirmar / Cancelar** son botones en la propia tarjeta, con «Deshacer».
- **Avisos** salen abajo y ocupan su propio espacio; no tapan contenido.

## Lo que hoy no existe en el sistema (requiere desarrollo)

- **Confirmar desde el panel:** solo existe el endpoint público con token (`POST /citas/publica/:id/confirmar`).
- **Estado de confirmación en la agenda:** `obtenerCitasAgenda` (`GET /citas`) no devuelve `confirmada`.
- **Cancelar con «Deshacer»:** cancelar elimina los trabajos en cola (recordatorio, confirmación, liberación). Para que deshacer sea seguro, el envío debe esperar los 5 segundos en el cliente, no revertirse después. También hay que decidir qué pasa si se cierra la app en ese intervalo.
- **Ficha de cliente de barbería** con última visita y nota a la vista: revisar qué datos entrega la API actual.
- **Lista «Por confirmar» de mañana:** consulta la fecha siguiente además de la de hoy.

## Decisiones abiertas

1. Cancelar en un toque con «Deshacer» contradice la Fase 24 («Confirmar antes de cancelar una cita»). ¿Se cambia solo en móvil?
2. ¿«Confirmar» del personal significa que el cliente ya avisó? ¿Debe quedar registrado quién confirmó?
3. ¿«Hoy» reemplaza en móvil a «Mi silla / Mi turno» y «Agenda», o se mantienen separadas?
4. Administrador y recepción: ¿ven «Mis citas» o todo el equipo al entrar? El mockup solo dibuja la vista de quien atiende.
5. Registrar una consulta no cambia el estado de la cita. ¿Debe pasarla a «En atención», o se mantiene así? El mockup no lo cambia.
6. Barra inferior propuesta: Hoy, Pacientes/Clientes, Caja, Más (Reportes pasa a «Más» para el administrador). ¿De acuerdo?
7. ¿Se ofrece «Cobrar sin iniciar» a una cita en espera? El mockup sí, dentro de «Opciones».
8. Montos rápidos de propina ($1, $2, $5) y de efectivo ($30, $40): ¿fijos, calculados según el total o configurables?

Sin dibujar: cobro grupal, pago mixto con detalle, recepción (sin historia clínica), modo soporte, modo oscuro, estados de carga y sin conexión, Caja y «Más».

## Archivos consultados

- `docs/plan.md` (fases 6, 6-B a 6-I, 12–16, 24, 25, 28, 30, 31), `docs/05-diseno-y-ux/Sistema_Visual.md`
- `apps/web/src/app/globals.css`, `app/layout.tsx`
- `apps/web/src/app/[tenantSlug]/admin/`: `mi-silla/page.tsx`, `agenda/page.tsx`, `pacientes/[pacienteId]/page.tsx`, `clientes/[clienteId]/page.tsx`
- `apps/web/src/components/admin/`: `CitaCard.tsx`, `ListaTurnosView.tsx`, `CobrarCitaModal.tsx`, `AdminSidebar.tsx`, `AdminPageHeader.tsx`, `ImpersonationBanner.tsx`, `LogoNegocioEditor.tsx`
- `apps/web/src/components/clinica/HistoriaClinica.tsx`, `components/ui/` (button, badge, card, alert, BottomAction)
- `apps/web/src/lib/`: `color.ts`, `industrias.ts`
- `apps/api/src/citas/`: `citas.controller.ts`, `citas.service.ts`, `dto/update-estado.dto.ts`

La configuración del logo se revisó pero no entra en estas cuatro pantallas. «Mi marca» no se usó.
