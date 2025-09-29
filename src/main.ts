import { ValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';

import { json } from 'express';

import { AppModule } from './app.module';

const configureApp = (app: Awaited<ReturnType<typeof NestFactory.create>>) => {
  app.setGlobalPrefix('v1');
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    }),
  );
  app.use(json({ limit: '1mb' }));
};

export interface BootstrapOptions {
  readonly port?: number;
  readonly listen?: boolean;
}

export async function createApp() {
  const app = await NestFactory.create(AppModule);
  configureApp(app);
  return app;
}

export async function bootstrap(options: BootstrapOptions = {}) {
  const { listen = true, port } = options;
  const app = await createApp();

  if (!listen) {
    await app.init();
    return app;
  }

  await app.listen(port ?? process.env.PORT ?? 3000);
  return app;
}

const shouldAutoBootstrap = () => {
  const isNodeRuntime =
    typeof process !== 'undefined' && process.release?.name === 'node';

  if (!isNodeRuntime) {
    return false;
  }

  const hasRequire = typeof require !== 'undefined';
  const hasModule = typeof module !== 'undefined';

  return hasRequire && hasModule && require.main === module;
};

if (shouldAutoBootstrap()) {
  void bootstrap();
}
