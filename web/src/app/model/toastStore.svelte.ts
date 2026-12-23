export class ToastStore {
  message = $state("");
  private timer: ReturnType<typeof setTimeout> | null = null;

  show(msg: string, durationMs = 2800): void {
    this.message = msg;
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      this.message = "";
      this.timer = null;
    }, durationMs);
  }

  destroy(): void {
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
  }
}
