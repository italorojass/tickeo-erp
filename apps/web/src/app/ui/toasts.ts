import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { ToastService } from '../core/toast';

@Component({
  selector: 'app-toasts',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="avisos" role="status" aria-live="polite">
      @for (t of toast.toasts(); track t.id) {
        <div class="aviso" [class.ok]="t.kind === 'ok'" [class.error]="t.kind === 'error'">
          <span style="flex:1">{{ t.text }}</span>
          <button type="button" (click)="toast.dismiss(t.id)" aria-label="Cerrar aviso">&times;</button>
        </div>
      }
    </div>
  `,
})
export class Toasts {
  protected readonly toast = inject(ToastService);
}
