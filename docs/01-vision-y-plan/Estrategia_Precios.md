# 💰 Estrategia de Precios (Oficial)

*Este documento anula cualquier modelo de precios mencionado en documentos de fases anteriores. Esta es la estrategia comercial oficial para el lanzamiento.*

## 1. El Target (Early Adopters)
**Barberías modernas/premium (4 a 10 sillas) en plazas comerciales.**
Estos locales tienen alto volumen de clientes, facturan bien, pero sufren un caos operativo interno (comisiones, facturación DGI). Están dispuestos a pagar por una solución que "simplemente funcione" y se vea premium.

## 2. El Gancho (Adquisición)
**1 Mes Gratis (30-Day Free Trial).**
- Sin tarjeta de crédito requerida al registro.
- Acceso al 100% de las funciones desde el día 1.
- Rompe la fricción de entrada y permite que el dueño vea el valor real (cómo le cuadra la caja perfectamente a fin de mes) antes de sacar su billetera.

### Cómo está implementada (migración `0023`)
Todo negocio nuevo nace en prueba, tanto por alta pública (`POST /auth/barberias`) como por el
onboarding asistido del SuperAdmin:

| Pieza | Dónde |
| :--- | :--- |
| Fecha de corte | `barberias.trial_termina_en`, 30 días desde el alta (`DIAS_TRIAL` en `common/constants/suscripcion.constants.ts`) |
| Pago confirmado | `barberias.es_pagante` — distingue "activo porque está en prueba" de "activo porque paga" |
| Conversión | `PATCH /super-admin/tenants/:id/pagante`, que además reactiva al tenant si había quedado suspendido |
| Vencimiento | Job diario a las 03:00 (`SUSCRIPCIONES_QUEUE`) que pasa a `suspendido_pago` las pruebas vencidas sin pago |
| Visibilidad | La lista de tenants del SuperAdmin muestra `diasRestantesTrial` por negocio |

La suspensión es **reversible y no borra nada**: marcar al negocio como pagante lo reactiva con todos
sus datos intactos, para el caso normal de que pague unos días tarde. Cada suspensión automática deja
una alerta `trial_vencido` en la consola y un registro `suspender_trial_vencido` en `audit_logs`, para
que una conversión perdida sea visible y no algo que pasó en silencio.

## 3. Modelo de Precios (Suscripción Fija Escalonada)
El modelo no restringe funciones. Todos los planes incluyen las funcionalidades premium (WhatsApp Evolution API, Facturación DGI, Pagos Yappy). El precio **solo escala según la cantidad de empleados** registrados en el local (el término que ve
cada tenant depende de su `terminologia_empleado`: Barbero, Groomer, Doctor…).

| Plan | Tamaño del Local | Precio Mensual | Funciones |
| :--- | :--- | :--- | :--- |
| **Starter** | 1 a 3 Empleados | **$29.99 / mes** | Todo Incluido (DGI, WhatsApp, Yappy) |
| **Pro** (Recomendado) | 4 a 8 Empleados | **$49.99 / mes** | Todo Incluido (DGI, WhatsApp, Yappy) |
| **Elite** | 9+ Empleados | **$79.99 / mes** | Todo Incluido (DGI, WhatsApp, Yappy) |

### ¿Por qué este modelo es ganador?
1. **Fácil de entender:** El dueño detesta las matemáticas complejas o cobros sorpresa por "comisiones ocultas". Una tarifa plana le da tranquilidad financiera.
2. **Justo:** Si el local es grande (8 empleados), el dueño gana mucho más dinero, por lo que pagar $50 le parece insignificante comparado con el valor que recibe.
3. **Alto margen de ganancia para ti:** Tus costos de servidor por local (usando la arquitectura de Hetzner) rondarán menos de $1 USD por local. Cobrando $50 a una barbería premium, tienes un margen operativo gigante.

## 4. Fee de Instalación (Pago Único)

**$99 USD, una sola vez, además de la mensualidad.**

El producto se vende como servicio, no como app — y esta es la parte que lo hace verdad. Un dueño de
barbería no se auto-configura un sistema con comisiones por empleado y facturación DGI mirando un
tutorial; si lo dejamos solo, abandona en la semana 1 del trial y nunca ve el valor. El fee cubre que
ese trabajo lo hagamos nosotros.

### Qué incluye (alcance cerrado)
| Entregable | Detalle |
| :--- | :--- |
| Carga del catálogo | Servicios con duración y precio, combos, productos de retail |
| Alta del equipo | Empleados con su PIN, rol y porcentaje de comisión (incluido el de productos) |
| Horarios base | Disponibilidad semanal por empleado |
| Migración de clientes | Importación del histórico desde CSV/Excel (módulo `importaciones`) |
| WhatsApp operativo | Instancia de Evolution API creada y vinculada por QR, plantillas de mensajes ajustadas |
| Datos fiscales | Configuración del módulo DGI con los datos reales del negocio |
| Identidad visual | Logo, color primario y terminología del vertical |
| Capacitación | Una sesión con el dueño y el equipo sobre agenda, cobro y cierre de caja |

### Qué NO incluye
Para que esto sea un fee y no consultoría infinita: no cubre desarrollo a medida, integración con
sistemas de terceros que no sean los ya soportados, soporte presencial recurrente, ni carga manual de
histórico que no venga en un archivo procesable.

### Cuándo se cobra — la decisión importante
**Al convertir, no al registrarse.** El fee se cobra junto con la primera mensualidad, cuando el dueño
decide quedarse al terminar el mes gratis. Nunca al inicio.

El motivo es que el mes gratis sin tarjeta es nuestra principal arma de adquisición (§2): poner $99 por
delante la anula por completo. Cobrando al final, además, el fee se paga contra trabajo ya entregado y
visible — para ese momento el local ya tiene sus datos cargados, su equipo entrenado y su WhatsApp
andando, así que el costo de irse es real y los $99 se leen como "pagar lo que ya me hicieron", no como
un riesgo por adelantado.

> **Cuándo invertir esta decisión:** si en la práctica terminamos haciendo onboardings completos para
> locales que después no convierten, el fee pasa a cobrarse por adelantado y se vuelve el filtro de
> seriedad. Es un ajuste de una línea en el discurso comercial, no un cambio de modelo — pero solo se
> hace con datos de conversión reales, no por intuición.

### Cómo usarlo para cerrar
El fee es la palanca de negociación, no un ingreso relevante en sí mismo:
- **Exonerado si firma anual.** Da caja por adelantado y corta el churn del mes 2-3, que es donde más
  duele. Es el uso preferido.
- **Ancla de precio.** Después de escuchar $99 de instalación, los $29.99 o $49.99 mensuales suenan
  chicos. Ese es medio propósito del número.
- **Marca blanca:** el fee de instalación del white-label es mayor ($199), porque implica configurar
  identidad completa y verificar el dominio propio del cliente.

### Cómo se cobra técnicamente (importante)
**Fuera de la aplicación.** Sigue sin existir un módulo de facturación de suscripciones: no hay campo
de fee único, ni historial de cobros al tenant, ni cobro automático. El módulo de Yappy es para que la
barbería le cobre a *su* cliente, no para que nosotros le cobremos a la barbería.

Lo que sí existe desde la migración `0023` es el **ciclo de la prueba** (§2): fecha de vencimiento,
marca de pago confirmado y suspensión automática al vencer. O sea, el sistema sabe *a quién hay que
cobrarle y desde cuándo*, pero el cobro en sí lo hacés vos.

En la práctica: el fee y la mensualidad se cobran por Yappy/transferencia/efectivo y se registran a
mano. Cuando entra el pago, el SuperAdmin marca al negocio como pagante
(`PATCH /super-admin/tenants/:id/pagante`), que es lo que lo saca de la prueba y lo reactiva si ya
había sido suspendido. Ante un impago posterior, las palancas siguen siendo
`estado = 'suspendido_pago'` + `bloqueadoPorPlataforma` desde la misma consola.

Si en algún momento queremos automatizar el cobro, falta lo que `0023` no cubre: historial de pagos por
tenant, fecha de próximo cobro y una pasarela de cobro recurrente de verdad.
**No prometer facturación automática a un cliente hasta que eso exista** — hoy el sistema avisa y
suspende, pero no cobra.

## 5. Upsell a Futuro (Fase 4)
- **Marca Blanca (White-label):** Vender la app con el logo y colores de la barbería en lugar de "Volumetrix" por $99 adicionales al mes.
- **Múltiples Sucursales:** Cobrar el "Plan Pro" multiplicador por cada sucursal adicional que un mismo dueño abra.

---

## 6. Sincronía con la base de datos (resuelto 2026-09-08)

Este documento y la base **ya están alineados**. Antes no lo estaban: la base tenía solo 2 planes
($29.00 y $79.00), el "Plan Pro" que este documento vende no existía en ningún lado, y el Plan
Individual de $6.00 figuraba como implementado en
[`IDEAS_FUTURAS_EXPANSION_Y_SOLO_PRENEUR.md`](./IDEAS_FUTURAS_EXPANSION_Y_SOLO_PRENEUR.md) sin tener
fila en `planes` ni valor en el enum `plan_suscripcion` — asignárselo a un tenant habría fallado en
runtime.

La migración `0023_planes_alineados_y_trial.sql` tomó este documento como fuente de verdad de precios
y nombres. Estado real en `planes` hoy:

| Nivel comercial | `planes.id` | Precio | Límite de empleados |
| :--- | :--- | ---: | ---: |
| Individual | `independiente` | $6.00 | 1 |
| Starter | `basico` | $29.99 | 3 |
| Pro | `pro` | $49.99 | 8 |
| Elite | `premium` | $79.99 | 999 (sin techo real) |

Los ids de la base se conservaron (`basico`/`premium` no se renombraron a `starter`/`elite`) porque son
los que referencia `barberias.plan_suscripcion` y el código; los nombres comerciales viven en
`planes.nombre`. Al tocar precios, cambiar **los dos lados**: este documento y la tabla.
