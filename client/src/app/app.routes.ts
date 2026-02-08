import { Routes } from '@angular/router';

export const routes: Routes = [
  { path: '', loadComponent: () => import('./components/terminal/terminal.component').then(m => m.TerminalComponent) },
  { path: '**', redirectTo: '' }
];
