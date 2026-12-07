import React from 'react';
import { describe, it, expect, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent } from '@testing-library/react';
import { ClientForm } from './ClientForm';
import { MAX_NOMBRE_CLIENTE, MAX_TELEFONO_CLIENTE, reservaClienteSchema } from '@/lib/types';

describe('ClientForm', () => {
  afterEach(() => {
    cleanup();
  });

  it('acepta un nombre de 51 caracteres (coherente con API maxLength=255) sin mostrar error ni bloquear', () => {
    const nombre51 = 'A'.repeat(51);
    expect(reservaClienteSchema.safeParse({ nombre: nombre51, telefono: '61234567' }).success).toBe(true);

    render(<ClientForm nombre={nombre51} telefono="61234567" onChange={() => {}} />);
    const inputNombre = screen.getByLabelText(/Nombre y apellido/i) as HTMLInputElement;
    expect(inputNombre.maxLength).toBe(MAX_NOMBRE_CLIENTE);
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('muestra error de validación cuando el nombre es muy corto o excede 255 caracteres', () => {
    const { rerender } = render(<ClientForm nombre="J" telefono="" onChange={() => {}} />);
    expect(screen.getByText(/al menos 2 caracteres/i)).toBeTruthy();

    rerender(<ClientForm nombre={'A'.repeat(256)} telefono="" onChange={() => {}} />);
    expect(screen.getByText(/no puede superar los 255 caracteres/i)).toBeTruthy();
  });

  it('limita el teléfono con maxLength=30 y muestra error si es inválido o excede 30 caracteres', () => {
    const { rerender } = render(<ClientForm nombre="Juan Pérez" telefono="123" onChange={() => {}} />);
    const inputTel = screen.getByLabelText(/WhatsApp/i) as HTMLInputElement;
    expect(inputTel.maxLength).toBe(MAX_TELEFONO_CLIENTE);
    expect(screen.getByText(/Verifica el número ingresado/i)).toBeTruthy();

    rerender(<ClientForm nombre="Juan Pérez" telefono={'6'.repeat(31)} onChange={() => {}} />);
    expect(screen.getByText(/no puede superar los 30 caracteres/i)).toBeTruthy();
  });

  it('muestra error al salir del campo vacío (blur)', () => {
    render(<ClientForm nombre="" telefono="" onChange={() => {}} />);
    const inputNombre = screen.getByLabelText(/Nombre y apellido/i);
    fireEvent.blur(inputNombre);
    expect(screen.getByText(/al menos 2 caracteres/i)).toBeTruthy();
  });
});
