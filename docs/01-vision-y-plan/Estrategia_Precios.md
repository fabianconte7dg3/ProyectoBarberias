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
**Fuera de la aplicación.** Hoy no existe ningún módulo de facturación de suscripciones: la tabla
`planes` solo tiene `precio_mensual` y `limite_empleados`, no hay campo de fee único, ni fechas de
trial, ni historial de cobros al tenant. El módulo de Yappy es para que la barbería le cobre a *su*
cliente, no para que nosotros le cobremos a la barbería.

En la práctica: el fee y la mensualidad se cobran por Yappy/transferencia/efectivo y se registran a
mano. La única palanca que el sistema sí tiene ante un impago es
`estado = 'suspendido_pago'` + `bloqueadoPorPlataforma` desde la consola SuperAdmin.

Si en algún momento queremos automatizar esto, hace falta trabajo que hoy no está en el roadmap:
tabla de suscripciones con fechas de trial y de próximo cobro, historial de pagos del tenant, y un job
que suspenda automáticamente. **No prometer facturación automática a un cliente hasta que eso exista.**

## 5. Upsell a Futuro (Fase 4)
- **Marca Blanca (White-label):** Vender la app con el logo y colores de la barbería en lugar de "Volumetrix" por $99 adicionales al mes.
- **Múltiples Sucursales:** Cobrar el "Plan Pro" multiplicador por cada sucursal adicional que un mismo dueño abra.

---

## 6. Nota de sincronía: este documento vs. la base de datos (2026-09-08)

Los precios y nombres de arriba **no coinciden con lo que hay implementado**. Verificado contra la tabla
`planes` y el enum `plan_suscripcion`:

| Aquí se documenta | En la base de datos hay |
| :--- | :--- |
| Starter $29.99 (1-3) | `basico` — "Plan Básico (Hasta 3 Empleados)", **$29.00**, límite 3 |
| Pro $49.99 (4-8) | *no existe* — no hay plan intermedio, ni en `planes` ni en el enum |
| Elite $79.99 (9+) | `premium` — "Plan Premium (Hasta 10 Empleados)", **$79.00**, límite 10 |
| Plan Individual $6.00 (según `IDEAS_FUTURAS_EXPANSION_Y_SOLO_PRENEUR.md`) | el enum tiene `independiente`, pero **no hay fila en `planes`** |

Los 2 planes reales los siembra la migración `0008_superadmin_operatividad.sql`. Antes de publicar
cualquier página de precios hay que decidir cuál de los dos lados es la verdad y alinear el otro —
vender un "Plan Pro $49.99" que el SuperAdmin no puede asignar sería un problema el primer día.
