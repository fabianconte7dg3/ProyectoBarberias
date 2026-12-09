import React from 'react';
import { describe, it, expect, afterEach, vi } from 'vitest';
import { render, screen, cleanup, fireEvent } from '@testing-library/react';
import RecetaPage from './page';
import { fetchApi } from '@/lib/api';

vi.mock('next/navigation', () => ({
  useParams: () => ({ tenantSlug: 'vet', pacienteId: 'pac-1', recetaId: 'rec-1' }),
}));
vi.mock('@/hooks/useAdminAuth', () => ({ useAdminAuth: () => ({ isAuthorized: true }) }));
vi.mock('@/lib/api', () => ({ fetchApi: vi.fn() }));

const receta = {
  id: 'rec-1',
  fecha: '2026-10-01',
  medicamentos: [
    { nombre: 'Amoxicilina', dosis: '250 mg', frecuencia: 'cada 12 h', duracion: '7 días' },
  ],
  indicaciones: 'Reposo',
  anuladaAt: null,
  empleadoNombre: 'Dra. Sofía',
  negocio: { nombre: 'Vet Central', telefono: '6000-0000', ruc: null, direccion: null },
  mascota: { nombre: 'Luna', especie: 'Perro', numeroExpediente: 7 },
  dueno: { nombre: 'Ana', telefono: '61112222' },
  profesional: { nombre: 'Dra. Sofía', registroProfesional: 'MV-123' },
};

describe('RecetaPage', () => {
  afterEach(() => cleanup());

  it('muestra la receta, permite imprimir y compartir al WhatsApp del dueño', async () => {
    vi.mocked(fetchApi).mockResolvedValue(receta);
    const print = vi.fn();
    vi.stubGlobal('print', print);
    render(<RecetaPage />);

    expect(await screen.findByRole('heading', { name: 'Vet Central' })).toBeTruthy();
    expect(screen.getByText('EXP-0007')).toBeTruthy();
    expect(screen.getByText('Idoneidad: MV-123')).toBeTruthy();
    expect(screen.getByText('Firma')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Imprimir o guardar PDF' }));
    expect(print).toHaveBeenCalled();

    const href = screen.getByRole('link', { name: /WhatsApp/ }).getAttribute('href')!;
    expect(href.startsWith('https://wa.me/50761112222?text=')).toBe(true);
    const texto = decodeURIComponent(href.split('text=')[1]);
    expect(texto).toContain('1. Amoxicilina');
    expect(texto).toContain('Mascota: Luna (Perro, EXP-0007)');
    expect(texto).toContain('Idoneidad MV-123');
    vi.unstubAllGlobals();
  });

  it('muestra la dirección del negocio bajo el nombre solo cuando existe', async () => {
    vi.mocked(fetchApi).mockResolvedValue({
      ...receta,
      negocio: { ...receta.negocio, direccion: 'Calle 5, local 2' },
    });
    const { unmount } = render(<RecetaPage />);
    expect(await screen.findByText('Calle 5, local 2')).toBeTruthy();
    unmount();

    vi.mocked(fetchApi).mockResolvedValue(receta);
    render(<RecetaPage />);
    await screen.findByRole('heading', { name: 'Vet Central' });
    expect(screen.queryByText('Calle 5, local 2')).toBeNull();
  });

  it('una receta anulada se marca y no se puede imprimir ni compartir', async () => {
    vi.mocked(fetchApi).mockResolvedValue({ ...receta, anuladaAt: '2026-10-02T00:00:00Z' });
    render(<RecetaPage />);

    expect(await screen.findByText('RECETA ANULADA')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Imprimir o guardar PDF' })).toBeNull();
    expect(screen.queryByRole('link', { name: /WhatsApp/ })).toBeNull();
  });
});
