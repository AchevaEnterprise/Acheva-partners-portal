import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { MAT_DIALOG_DATA, MatDialog, MatDialogRef } from '@angular/material/dialog';
import { filter, Observable } from 'rxjs';

export interface IConfirmData {
  title: string;
  message: string;
  confirmLabel?: string;
  destructive?: boolean;
}

@Component({
  selector: 'app-confirm-dialog',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="pt-dialog">
      <h2>{{ data.title }}</h2>
      <p>{{ data.message }}</p>
      <div class="pt-dialog__actions">
        <button type="button" class="pt-btn pt-btn--outline" (click)="ref.close(false)">
          Cancel
        </button>
        <button
          type="button"
          class="pt-btn"
          [class.pt-btn--danger]="data.destructive"
          (click)="ref.close(true)"
        >
          {{ data.confirmLabel ?? 'Confirm' }}
        </button>
      </div>
    </div>
  `,
})
export class ConfirmDialog {
  readonly ref = inject(MatDialogRef<ConfirmDialog, boolean>);
  readonly data = inject<IConfirmData>(MAT_DIALOG_DATA);
}

/** Opens the confirm sheet and emits once, only if the user confirms. */
export function confirmFirst(dialog: MatDialog, data: IConfirmData): Observable<true> {
  return dialog
    .open<ConfirmDialog, IConfirmData, boolean>(ConfirmDialog, { data, autoFocus: false })
    .afterClosed()
    .pipe(filter((confirmed): confirmed is true => confirmed === true));
}
