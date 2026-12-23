import { Routes } from '@angular/router';
import { signedInGuard, signedOutGuard } from './core/guards/auth.guard';

export const routes: Routes = [
  {
    path: 'login',
    canActivate: [signedOutGuard],
    title: 'Sign in · Acheva Partners',
    loadComponent: () => import('./features/auth/login/login').then((m) => m.Login),
  },
  {
    // The invite's token arrives in the fragment (#token=…&email=…), which
    // no server ever receives; the page reads it, then clears it.
    path: 'register',
    title: 'Join your team · Acheva Partners',
    loadComponent: () => import('./features/auth/register/register').then((m) => m.Register),
  },
  {
    path: 'forgot-password',
    canActivate: [signedOutGuard],
    title: 'Forgot password · Acheva Partners',
    loadComponent: () => import('./features/auth/forgot-password/forgot-password').then((m) => m.ForgotPassword),
  },
  {
    // The reset link's token arrives in the fragment (#token=…), like an
    // invite's: no server receives it, and the page clears it at once.
    path: 'reset-password',
    title: 'Choose a new password · Acheva Partners',
    loadComponent: () => import('./features/auth/reset-password/reset-password').then((m) => m.ResetPassword),
  },
  {
    path: '',
    canActivate: [signedInGuard],
    canActivateChild: [signedInGuard],
    loadComponent: () => import('./layout/layout').then((m) => m.Layout),
    children: [
      { path: '', pathMatch: 'full', redirectTo: 'dashboard' },
      {
        path: 'dashboard',
        title: 'Dashboard · Acheva Partners',
        loadComponent: () => import('./features/dashboard/dashboard').then((m) => m.Dashboard),
      },
      {
        path: 'branding',
        title: 'Branding · Acheva Partners',
        loadComponent: () => import('./features/branding/branding').then((m) => m.Branding),
      },
      {
        path: 'universities',
        title: 'Universities · Acheva Partners',
        loadComponent: () => import('./features/universities/universities').then((m) => m.Universities),
      },
      {
        path: 'universities/:id',
        title: 'University · Acheva Partners',
        loadComponent: () => import('./features/universities/university').then((m) => m.University),
      },
      {
        path: 'billing',
        title: 'Billing · Acheva Partners',
        loadComponent: () => import('./features/billing/billing').then((m) => m.Billing),
      },
      {
        path: 'payments',
        title: 'Payments · Acheva Partners',
        loadComponent: () => import('./features/payments/payments').then((m) => m.Payments),
      },
      {
        path: 'invoices',
        title: 'Invoices · Acheva Partners',
        loadComponent: () => import('./features/invoices/invoices').then((m) => m.Invoices),
      },
      {
        path: 'invoices/:id',
        title: 'Invoice · Acheva Partners',
        loadComponent: () => import('./features/invoices/invoice').then((m) => m.Invoice),
      },
      {
        path: 'team',
        title: 'Team · Acheva Partners',
        loadComponent: () => import('./features/team/team').then((m) => m.Team),
      },
      {
        path: 'activity',
        title: 'Activity · Acheva Partners',
        loadComponent: () => import('./features/activity/activity').then((m) => m.Activity),
      },
      {
        path: 'account',
        title: 'My account · Acheva Partners',
        loadComponent: () => import('./features/account/account').then((m) => m.Account),
      },
    ],
  },
  { path: '**', redirectTo: 'dashboard' },
];
