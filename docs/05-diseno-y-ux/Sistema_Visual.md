# Sistema Visual — Tanda 0 (Base UI · Propuesta A "Claro y sobrio")

Guía de referencia rápida para migrar páginas y módulos sin duplicar estilos ni romper accesibilidad o white-labeling.

---

## 1. Tokens y Reglas (`apps/web/src/app/globals.css`)

| Rol | Token CSS / Clase Tailwind | Valor claro | Uso |
|---|---|---|---|
| Fondo base | `--background` (`bg-background`) | `#ffffff` | Lienzo principal |
| Superficie sutil | `--surface` (`bg-surface`) | `#fafafa` | Sidebars, headers de tabla, tarjetas secundarias |
| Superficie hover | `--surface-hover` (`bg-surface-hover`) | `#f4f4f5` | Hover neutro |
| Texto principal | `--foreground` (`text-foreground`) | `#111827` | Títulos, contenido, cifras |
| Texto secundario | `--muted-foreground` (`text-muted-foreground`) | `#52525b` | Subtítulos, metadatos, hints |
| Íconos/trazo | `--outline` (`text-outline`) | `#6b7280` | Íconos dentro de inputs y enlaces sutiles |
| Bordes | `--border`, `--border-strong`, `--input` | `#e4e4e7`, `#d4d4d8` | Divisores finos de 1px y bordes de inputs |
| Acento único | `--primary`, `--primary-foreground` | `#0f766e` / `#ffffff` | CTA primario, elemento activo, foco |
| Acento suave | `--primary-soft`, `--primary-border` | `color-mix(...)` | Selección activa, badges de marca |
| Neutros UI | `--secondary`, `--muted`, `--accent` | `#f4f4f5` | **Siempre neutros** (nunca de color marca) |
| Estados | `--success`, `--warning`, `--destructive` + `-soft` / `-border` | `#15803d`, `#b45309`, `#b91c1c` | Confirmado/ok, en espera/aviso, ausente/error |

### Reglas clave
- **Un solo acento**: usar `--primary` exclusivamente para la acción principal o estado activo; no mezclar colores de marca con `--secondary` o `--accent`.
- **Números alineados**: `body` aplica `tabular-nums` por defecto y existe la utilidad `@utility tabular` para tablas, precios y horas.
- **Áreas táctiles >= 44px**: botones, inputs, selects, tabs, switches y cierres de diálogo garantizan `>= 44px` (`min-h-11` / `size-11`) en móvil.
- **Radios coherentes**: controles (`rounded-lg` / 10px), tarjetas/tablas (`rounded-xl` / 12px), modales/hojas (`rounded-2xl` / 14px).
- **Super Admin y Dark Mode**: `[data-surface="executive"]` comparte exactamente el mismo sistema neutro; `.dark` mantiene contraste alto sobre neutros oscuros (`#09090b` / `#121215`).
- **Clases corregidas**: `text-outline` (`--color-outline`) y `animate-pulse-slow` (con soporte `prefers-reduced-motion`).

---

## 2. White-labeling (`src/lib/color.ts` + `app/[tenantSlug]/layout.tsx`)

`getTenantThemeVars(tenant.colorPrimario)` mantiene el mecanismo de variables CSS inline en `[tenantSlug]/layout.tsx` y calcula automáticamente:
- `--primary` (fallback `#0f766e` si es `null` o inválido).
- `--primary-foreground` (`#ffffff` o `#050507`, garantizando contraste WCAG AA >= 4.5:1).
- `--ring` (oscurecido si el color primario es muy claro, >= 3:1 sobre blanco).
- `--primary-soft` y `--primary-border` derivados vía `color-mix` (adaptables a claro y oscuro).
- Pares equivalentes `--sidebar-primary`, `--sidebar-primary-foreground` y `--sidebar-ring`.

---

## 3. Catálogo de Componentes (`@/components/ui/*`)

### `Button` (`button.tsx`)
Variantes: `default | outline | secondary | ghost | destructive | destructive-soft | link`.
Tamaños: `default` (44px), `sm` (44px móvil / 36px `sm+`), `lg` (48px), `icon` (44px), `icon-sm`, `icon-lg`. Soporta `loading?: boolean`.
```tsx
<Button variant="default" loading={guardando} onClick={guardar}>
  Guardar cambios
</Button>
```

### `Field` (`field.tsx`) y `Label` (`label.tsx`)
Envuelve controles con `id`, `aria-invalid` y `aria-describedby` automáticos vía contexto.
```tsx
<Field label="Nombre completo" hint="Visible en el comprobante" error={errors.nombre} required>
  <Input placeholder="Ej. Mateo Silva" />
</Field>
```

### `Input` (`input.tsx`), `Textarea` (`textarea.tsx`), `Select` (`select.tsx`)
Altura mínima 44px (`text-base sm:text-sm` para evitar zoom en iOS). `Input` acepta `leadingIcon` y `trailingIcon`. `Select` estiliza `<select>` nativo con chevron.
```tsx
<Input leadingIcon={<Search />} placeholder="Buscar cliente..." />
<Textarea rows={3} placeholder="Notas clínicas o de corte..." />
<Select value={rol} onChange={(e) => setRol(e.target.value)}>
  <option value="empleado">Profesional</option>
  <option value="admin">Administrador</option>
</Select>
```

### `Switch` (`switch.tsx`)
Basado en `@base-ui/react/switch` con hitbox táctil >= 44px y fila opcional `label` + `description`.
```tsx
<Switch
  id="pausa"
  checked={pausado}
  onCheckedChange={setPausado}
  label="Pausar reservas en línea"
  description="Bloquea nuevas citas desde el enlace público"
/>
```

### `Card` (`card.tsx`)
Partes: `Card`, `CardHeader`, `CardTitle`, `CardDescription`, `CardAction`, `CardContent`, `CardFooter`. Variantes: `default | surface | interactive | selected`.
```tsx
<Card variant={seleccionado ? 'selected' : 'interactive'}>
  <CardHeader>
    <div>
      <CardTitle>Corte clásico</CardTitle>
      <CardDescription>30 min · Tijera y máquina</CardDescription>
    </div>
    <CardAction className="font-semibold tabular">$22.00</CardAction>
  </CardHeader>
</Card>
```

### `Badge` (`badge.tsx`)
Variantes semánticas: `neutral | primary | success | warning | destructive | solid`. Prop opcional `dot`.
```tsx
<Badge variant="success" dot>Confirmado</Badge>
<Badge variant="warning" dot>En espera</Badge>
```

### `Tabs` (`tabs.tsx`)
Accesible con teclado (`@base-ui/react/tabs`). `TabsList` acepta `variant="segmented" | "underline"`.
```tsx
<Tabs defaultValue="parrilla">
  <TabsList variant="segmented">
    <TabsTrigger value="parrilla">Parrilla</TabsTrigger>
    <TabsTrigger value="lista">Lista</TabsTrigger>
  </TabsList>
  <TabsContent value="parrilla">...</TabsContent>
</Tabs>
```

### `Table` (`table.tsx`)
Partes: `Table`, `TableHeader`, `TableBody`, `TableFooter`, `TableHead`, `TableRow`, `TableCell`, `TableCaption`. Con `mobileCards` en `<Table>` y `label` en `<TableCell>`, se muestra como tarjetas en `< md` y tabla en escritorio.
```tsx
<Table mobileCards>
  <TableHeader>
    <TableRow>
      <TableHead>Cliente</TableHead>
      <TableHead>Total</TableHead>
    </TableRow>
  </TableHeader>
  <TableBody>
    <TableRow>
      <TableCell label="Cliente">Carlos Mendoza</TableCell>
      <TableCell label="Total">$35.00</TableCell>
    </TableRow>
  </TableBody>
</Table>
```

### `Dialog` (`dialog.tsx`) y `ConfirmDialog` (`confirm-dialog.tsx`)
`Dialog` incluye focus trap, Escape, bloqueo de scroll del body, scroll interno (`DialogBody`) y presentación de hoja inferior (`rounded-t-2xl`) en móvil.
```tsx
<Dialog open={open} onOpenChange={setOpen}>
  <DialogContent size="md">
    <DialogHeader>
      <DialogTitle>Nueva cita</DialogTitle>
      <DialogDescription>Registra una cita manual o walk-in.</DialogDescription>
    </DialogHeader>
    <DialogBody>...</DialogBody>
    <DialogFooter>
      <Button variant="outline" onClick={() => setOpen(false)}>Cancelar</Button>
      <Button onClick={guardar}>Confirmar</Button>
    </DialogFooter>
  </DialogContent>
</Dialog>

<ConfirmDialog
  open={confirmar}
  onOpenChange={setConfirmar}
  title="¿Cancelar esta cita?"
  description="El horario volverá a quedar disponible."
  variant="destructive"
  confirmLabel="Cancelar cita"
  onConfirm={cancelarCita}
/>
```

### `Alert` (`alert.tsx`) y `Toast` (`toast.tsx`)
`Alert` para avisos inline (`neutral | info | success | warning | destructive`, con `onDismiss`). `ToastProvider` + `useToast()` (`toast.success`, `toast.error`, `toast.warning`, `toast.info`).
```tsx
<Alert variant="warning" title="Caja sin abrir">Abre turno para registrar cobros.</Alert>

// En componente cliente dentro de <ToastProvider>:
const toast = useToast();
toast.success('Cita guardada', 'Se envió confirmación por WhatsApp.');
```

### `EmptyState` (`empty-state.tsx`) y `Skeleton` (`skeleton.tsx`)
```tsx
<EmptyState
  icon={<Calendar />}
  title="Sin turnos pendientes"
  description="Usa Walk-in para registrar un cliente presencial."
  action={<Button size="sm">Nuevo turno</Button>}
/>
<Skeleton className="h-20 w-full" />
```

### `StatCard` (`stat-card.tsx`), `Avatar` (`avatar.tsx`), `PageHeader` (`page-header.tsx`)
```tsx
<PageHeader
  eyebrow="Barbería Central · Mateo Silva"
  title="Mi silla"
  actions={<Button variant="outline" size="sm">+ Walk-in</Button>}
/>
<StatCard label="Comisión" value="$57.00" hint="de $114.00" trend={{ text: '+12%', tone: 'success' }} />
<Avatar name="Mateo Silva" size="md" selected />
```

### `BottomAction` (`BottomAction.tsx`)
Barra fija inferior con espaciador automático medido por `ResizeObserver` (o `paddingBottom` si el padre es `flex-row`) para **no tapar contenido**. Soporta `summary` opcional.
```tsx
<BottomAction
  disabled={!valido}
  onClick={continuar}
  summary={<div><p className="text-xs text-muted-foreground">Corte clásico</p><p className="font-bold tabular">$22.00</p></div>}
>
  Fecha y hora
</BottomAction>
```
