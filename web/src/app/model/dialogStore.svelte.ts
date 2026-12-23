export interface DialogRequest {
  kind: "alert" | "confirm";
  title: string;
  description: string;
  confirmLabel: string;
  cancelLabel: string;
  destructive?: boolean;
}

export class DialogStore {
  current = $state<DialogRequest | null>(null);
  private resolver: ((value: boolean) => void) | null = null;

  open = $derived(this.current !== null);

  alert(description: string, title = "Внимание"): Promise<void> {
    this.cancelPending();
    return new Promise((resolve) => {
      this.current = {
        kind: "alert",
        title,
        description,
        confirmLabel: "Понятно",
        cancelLabel: "",
      };
      this.resolver = () => resolve();
    });
  }

  confirm(
    description: string,
    opts?: {
      title?: string;
      confirmLabel?: string;
      cancelLabel?: string;
      destructive?: boolean;
    },
  ): Promise<boolean> {
    this.cancelPending();
    return new Promise((resolve) => {
      this.current = {
        kind: "confirm",
        title: opts?.title || "Подтверждение",
        description,
        confirmLabel: opts?.confirmLabel || "Продолжить",
        cancelLabel: opts?.cancelLabel || "Отмена",
        destructive: opts?.destructive,
      };
      this.resolver = resolve;
    });
  }

  respond(ok: boolean): void {
    const fn = this.resolver;
    this.resolver = null;
    this.current = null;
    fn?.(ok);
  }

  private cancelPending(): void {
    if (this.resolver) {
      const fn = this.resolver;
      this.resolver = null;
      this.current = null;
      fn(false);
    }
  }
}
