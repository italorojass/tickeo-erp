import { Routes } from '@angular/router';
import { requierePermiso, sesionIniciada, yaEntro } from './core/guards';

export const routes: Routes = [
  {
    path: 'entrar',
    canActivate: [yaEntro],
    title: 'Entrar · TICKEO',
    loadComponent: () => import('./features/login/login').then((m) => m.LoginPage),
  },
  {
    path: '',
    canActivate: [sesionIniciada],
    children: [
      {
        path: '',
        title: 'Panel · TICKEO',
        loadComponent: () => import('./features/dashboard/dashboard').then((m) => m.DashboardPage),
      },
      {
        path: 'escanear',
        title: 'Escanear · TICKEO',
        loadComponent: () => import('./features/scan/scan').then((m) => m.ScanPage),
      },
      {
        path: 'catalogo',
        title: 'Catálogo · TICKEO',
        loadComponent: () => import('./features/catalog/catalog').then((m) => m.CatalogPage),
      },
      {
        path: 'catalogo/nuevo',
        canActivate: [requierePermiso('catalog:write')],
        title: 'Nuevo producto · TICKEO',
        loadComponent: () => import('./features/catalog/product-new').then((m) => m.ProductNewPage),
      },
      {
        path: 'stock',
        title: 'Stock · TICKEO',
        loadComponent: () => import('./features/stock/stock').then((m) => m.StockPage),
      },
      {
        path: 'recepcion',
        canActivate: [requierePermiso('stock:receive')],
        title: 'Recepción · TICKEO',
        loadComponent: () => import('./features/receive/receive').then((m) => m.ReceivePage),
      },
      {
        path: 'conteo',
        canActivate: [requierePermiso('stock:count')],
        title: 'Inventario físico · TICKEO',
        loadComponent: () => import('./features/counts/counts').then((m) => m.CountsPage),
      },
      {
        path: 'conteo/:id',
        canActivate: [requierePermiso('stock:count')],
        title: 'Conteo · TICKEO',
        loadComponent: () => import('./features/counts/count-detail').then((m) => m.CountDetailPage),
      },
      { path: '**', redirectTo: '' },
    ],
  },
];
