import { ClientesService } from '../../src/clientes/clientes.service';
import { PacientesService } from '../../src/pacientes/pacientes.service';
import * as schema from '../../src/database/schema';
import {
  appDb,
  closeTestDb,
  crearClienteFixture,
  crearTenantFixture,
  runInTenantScope,
} from './setup/test-db';

describe('Búsqueda sin tildes ni mayúsculas en clientes y pacientes (integración)', () => {
  const clientesService = new ClientesService();
  const pacientesService = new PacientesService();

  let vetTenant: typeof schema.barberias.$inferSelect;
  let otroTenant: typeof schema.barberias.$inferSelect;

  beforeAll(async () => {
    vetTenant = await crearTenantFixture({
      nombreComercial: 'Vet Búsqueda',
      industria: 'veterinaria',
    });
    otroTenant = await crearTenantFixture({
      nombreComercial: 'Vet Ajena',
      industria: 'veterinaria',
    });

    const clienteA = await crearClienteFixture(vetTenant.id, {
      nombreCompleto: 'José Ñandú Peña',
      telefonoWhatsapp: '+50761110001',
    });
    const clienteB = await crearClienteFixture(vetTenant.id, {
      nombreCompleto: 'MARÍA ÁNGEL',
      telefonoWhatsapp: '+50761110002',
    });
    const clienteOtro = await crearClienteFixture(otroTenant.id, {
      nombreCompleto: 'José Ajeno',
      telefonoWhatsapp: '+50769990001',
    });

    await runInTenantScope(appDb, vetTenant.id, async () => {
      await pacientesService.create({
        clienteId: clienteA.id,
        nombre: 'Simón',
        camposPersonalizados: { especie: 'Perro' },
      });
      await pacientesService.create({
        clienteId: clienteB.id,
        nombre: 'Muñeca Ágatha',
        camposPersonalizados: { especie: 'Gato' },
      });
    });

    await runInTenantScope(appDb, otroTenant.id, async () => {
      await pacientesService.create({
        clienteId: clienteOtro.id,
        nombre: 'Simón Ajeno',
        camposPersonalizados: { especie: 'Perro' },
      });
    });
  });

  afterAll(async () => {
    await closeTestDb();
  });

  it('GET /clientes?q= encuentra por nombre sin distinguir tildes, ñ ni mayúsculas dentro del tenant', async () => {
    const porSinTildes = await runInTenantScope(appDb, vetTenant.id, () =>
      clientesService.findAll('jose nandu'),
    );
    expect(porSinTildes.map((c) => c.nombreCompleto)).toEqual([
      'José Ñandú Peña',
    ]);

    const porMayusculas = await runInTenantScope(appDb, vetTenant.id, () =>
      clientesService.findAll('MARIA ANGEL'),
    );
    expect(porMayusculas.map((c) => c.nombreCompleto)).toEqual(['MARÍA ÁNGEL']);

    const porConTildes = await runInTenantScope(appDb, vetTenant.id, () =>
      clientesService.findAll('maría ángel'),
    );
    expect(porConTildes.map((c) => c.nombreCompleto)).toEqual(['MARÍA ÁNGEL']);
  });

  it('GET /pacientes/buscar?q= encuentra por mascota o dueño sin distinguir tildes, ñ ni mayúsculas dentro del tenant', async () => {
    const porMascota = await runInTenantScope(appDb, vetTenant.id, () =>
      pacientesService.buscarVeterinaria({ q: 'simon' }),
    );
    expect(porMascota.total).toBe(1);
    expect(porMascota.items[0].nombre).toBe('Simón');

    const porMascotaEne = await runInTenantScope(appDb, vetTenant.id, () =>
      pacientesService.buscarVeterinaria({ q: 'MUNECA AGATHA' }),
    );
    expect(porMascotaEne.total).toBe(1);
    expect(porMascotaEne.items[0].nombre).toBe('Muñeca Ágatha');

    const porDueno = await runInTenantScope(appDb, vetTenant.id, () =>
      pacientesService.buscarVeterinaria({ q: 'pena' }),
    );
    expect(porDueno.total).toBe(1);
    expect(porDueno.items[0].nombre).toBe('Simón');
  });
});
