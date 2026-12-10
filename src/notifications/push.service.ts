import { Injectable, Logger } from '@nestjs/common';
import { cert, getApps, initializeApp } from 'firebase-admin/app';
import { getMessaging } from 'firebase-admin/messaging';
import * as path from 'path';

@Injectable()
export class PushService {
  private readonly logger = new Logger(PushService.name);
  private isInitialized = false;

  constructor() {
    this.initializeFirebase();
  }

  private initializeFirebase() {
    try {
      if (getApps().length === 0) {
        // Inicialización usando el JSON de cuenta de servicio real para Firebase Admin
        const serviceAccount = require(
          path.join(process.cwd(), 'serviceAccountKey.json'),
        );

        initializeApp({
          credential: cert(serviceAccount),
        });
        this.logger.log('Firebase Admin inicializado correctamente.');
      }
      this.isInitialized = true;
    } catch (error) {
      this.logger.error(
        'Error inicializando Firebase Admin SDK. Asegúrate de configurar GOOGLE_APPLICATION_CREDENTIALS o el serviceAccount.json',
        error,
      );
    }
  }

  async sendPushNotification(
    fcmToken: string,
    title: string,
    body: string,
    data?: any,
  ) {
    if (!this.isInitialized || !fcmToken) {
      this.logger.warn(
        'Omisión Push: Firebase no inicializado o token inválido.',
      );
      return;
    }

    try {
      const message = {
        notification: {
          title,
          body,
        },
        data: data ? { payload: JSON.stringify(data) } : undefined,
        token: fcmToken,
      };

      const response = await getMessaging().send(message);
      this.logger.log(`Mensaje enviado exitosamente a FCM: ${response}`);
    } catch (error) {
      this.logger.error(`Error enviando mensaje push: ${error.message}`, error);
    }
  }
}
