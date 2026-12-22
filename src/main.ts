import { bootstrapApplication } from '@angular/platform-browser';
import { App } from './app/app';
import { appConfig } from './app/app.config';
import { installInputGuard } from './app/core/security/input-guard';

// Every text box is held to the input rules as it is typed in (2026-12-13).
installInputGuard();

bootstrapApplication(App, appConfig).catch((err) => console.error(err));
