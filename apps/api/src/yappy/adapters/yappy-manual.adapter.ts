import { IYappyInitResponse, IYappyPort } from './yappy.port';

export class YappyManualAdapter implements IYappyPort {
  constructor(private readonly numeroPersonal: string) {}

  initiatePayment(orderId: string, monto: number): Promise<IYappyInitResponse> {
    void monto;
    // En modo manual, no hay llamadas al API real.
    // Solo devolvemos la info necesaria para que el cajero le pida al cliente que transfiera al número.
    return Promise.resolve({
      modo: 'manual',
      orderId,
      numeroPersonal: this.numeroPersonal,
    });
  }
}
