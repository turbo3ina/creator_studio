<script lang="ts">
  import { onMount, tick } from "svelte";

  let { when = $bindable("") }: { when: string } = $props();
  const rowHeight = 36;
  const cycles = 5;
  const periods = [0, 24, 60];
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const restored = when ? new Date(when) : null;
  const initial = restored && restored.getTime() > now.getTime()
    ? restored
    : new Date(Math.ceil((now.getTime() + 15 * 60_000) / 60_000) * 60_000);
  const initialDay = Math.round((Date.UTC(initial.getFullYear(), initial.getMonth(), initial.getDate())
    - Date.UTC(today.getFullYear(), today.getMonth(), today.getDate())) / 86_400_000);
  const pad = (value: number) => String(value).padStart(2, "0");
  const dateAt = (index: number) =>
    new Date(today.getFullYear(), today.getMonth(), today.getDate() + index);
  const dayFormatter = new Intl.DateTimeFormat("ru-RU", { weekday: "short", day: "numeric", month: "short" });
  const fullFormatter = new Intl.DateTimeFormat("ru-RU", { dateStyle: "long", timeStyle: "short" });
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;

  let dayCount = $state(Math.max(366, initialDay + 15));
  let indices = $state([initialDay, 2 * periods[1] + initial.getHours(), 2 * periods[2] + initial.getMinutes()]);
  let currentTime = $state(Date.now());
  const wheels: HTMLDivElement[] = [];
  const cycleItems = (period: number) =>
    Array.from({ length: cycles * period }, (_, i) => pad(i % period));
  const hours = cycleItems(periods[1]);
  const minutes = cycleItems(periods[2]);
  const hour = $derived(indices[1] % periods[1]);
  const minute = $derived(indices[2] % periods[2]);
  const days = $derived(Array.from({ length: dayCount }, (_, i) => {
    if (i === 0) return "Сегодня";
    if (i === 1) return "Завтра";
    const day = dateAt(i);
    const year = day.getFullYear() === today.getFullYear() ? "" : " " + day.getFullYear();
    return dayFormatter.format(day) + year;
  }));
  const columns = $derived([
    { label: "День", items: days },
    { label: "Часы", items: hours },
    { label: "Минуты", items: minutes },
  ]);
  const localValue = $derived.by(() => {
    const date = dateAt(indices[0]);
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(hour)}:${pad(minute)}`;
  });
  const selectedDate = $derived(new Date(localValue));
  const valid = $derived(selectedDate.getTime() > currentTime &&
    selectedDate.getHours() === hour && selectedDate.getMinutes() === minute);

  $effect(() => {
    when = valid ? localValue : "";
  });

  function select(column: number, index: number) {
    const period = periods[column];
    // Recenter on an equivalent value before the ends of the repeated list.
    if (period && (index < period || index >= (cycles - 1) * period)) {
      index = 2 * period + ((index % period) + period) % period;
    }
    index = Math.max(0, Math.min(columns[column].items.length - 1, index));
    indices[column] = index;
    if (column === 0 && index >= dayCount - 14) dayCount += 366;
  }

  function move(column: number, index: number) {
    select(column, index);
    wheels[column].scrollTop = indices[column] * rowHeight;
  }

  function onScroll(column: number, element: HTMLDivElement) {
    const index = Math.round(element.scrollTop / rowHeight);
    select(column, index);
    if (indices[column] !== index) {
      element.scrollTop = indices[column] * rowHeight;
    }
  }

  function onKey(column: number, event: KeyboardEvent) {
    const step = event.key === "ArrowDown" ? 1 : event.key === "ArrowUp" ? -1 : 0;
    if (!step) return;
    event.preventDefault();
    move(column, indices[column] + step);
  }

  onMount(() => {
    void tick().then(() => wheels.forEach((wheel, i) => {
      wheel.scrollTop = indices[i] * rowHeight;
    }));
    const timer = setInterval(() => currentTime = Date.now(), 1000);
    return () => clearInterval(timer);
  });
</script>

<div class="schedule-picker" data-vaul-no-drag>
  <div class="local-time">Местное время · {zone}</div>
  <div class="wheel-labels" aria-hidden="true">
    {#each columns as column}
      <span>{column.label}</span>
    {/each}
  </div>
  <div class="wheels">
    {#each columns as column, columnIndex}
      <div
        class="wheel"
        role="listbox"
        aria-label={column.label}
        aria-activedescendant={`schedule-${columnIndex}-${indices[columnIndex]}`}
        tabindex="0"
        bind:this={wheels[columnIndex]}
        onscroll={(event) => onScroll(columnIndex, event.currentTarget)}
        onkeydown={(event) => onKey(columnIndex, event)}
      >
        {#each column.items as item, index}
          <button
            type="button"
            role="option"
            id={`schedule-${columnIndex}-${index}`}
            tabindex="-1"
            aria-selected={index === indices[columnIndex]}
            onclick={() => move(columnIndex, index)}
          >{item}</button>
        {/each}
      </div>
    {/each}
  </div>
  <div class={["summary", !valid && "invalid"]} aria-live="polite">
    {#if valid}
      <span>Пост будет опубликован</span>
      <strong>{fullFormatter.format(selectedDate)}</strong>
    {:else}
      <strong>Выберите доступное время в будущем</strong>
    {/if}
  </div>
</div>

<style>
  .schedule-picker {
    min-width: 0;
  }
  .local-time {
    color: var(--wb-muted);
    font-size: 12px;
    margin-bottom: 10px;
  }
  .wheel-labels, .wheels {
    display: grid;
    grid-template-columns: minmax(0, 1.65fr) repeat(2, minmax(0, .7fr));
    gap: 3px;
  }
  .wheel-labels {
    color: var(--wb-muted);
    text-align: center;
    font-size: 11px;
    margin-bottom: 5px;
  }
  .wheels {
    position: relative;
    isolation: isolate;
  }
  .wheels::before {
    content: "";
    position: absolute;
    inset: 72px 0 auto;
    height: 36px;
    border-radius: 9px;
    background: color-mix(in srgb, var(--wb-accent) 12%, var(--wb-surface));
    z-index: -1;
  }
  .wheel {
    height: 180px;
    overflow-y: auto;
    scrollbar-width: none;
    scroll-snap-type: y mandatory;
    overscroll-behavior: contain;
    touch-action: pan-y;
    padding: 72px 0;
    border-radius: 9px;
    min-width: 0;
  }
  .wheel::-webkit-scrollbar {
    display: none;
  }
  .wheel button {
    display: block;
    width: 100%;
    height: 36px;
    border: 0;
    padding: 0 3px;
    background: transparent;
    color: var(--wb-muted);
    font-size: 14px;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    scroll-snap-align: center;
    cursor: pointer;
  }
  .wheel button[aria-selected="true"] {
    color: var(--wb-link);
    font-weight: 650;
  }
  .wheel:focus-visible {
    outline: 2px solid var(--wb-accent);
    outline-offset: -2px;
  }
  .summary {
    display: flex;
    flex-direction: column;
    gap: 3px;
    margin-top: 10px;
    padding: 10px 12px;
    border-radius: 11px;
    color: var(--wb-link);
    background: color-mix(in srgb, var(--wb-accent) 12%, var(--wb-surface));
  }
  .summary span {
    font-size: 11px;
  }
  .summary strong {
    font-size: 13px;
    font-weight: 650;
  }
  .summary.invalid {
    color: var(--wb-danger);
    background: color-mix(in srgb, var(--wb-danger) 10%, var(--wb-surface));
  }

  .local-time { margin-bottom: 8px; color: var(--wb-polish-muted); }
  .wheel-labels, .wheels { gap: 4px; }
  .wheel-labels { margin-bottom: 4px; color: var(--wb-polish-muted); font-size: 12px; }
  .wheels::before { border-radius: 8px; background: color-mix(in srgb, var(--wb-text) 7%, var(--wb-surface)); }
  .wheel button { font-variant-numeric: tabular-nums; color: var(--wb-polish-muted); }
  .wheel button[aria-selected="true"] { color: var(--wb-text); font-weight: 600; }
  .summary { box-sizing: border-box; height: 66px; flex-shrink: 0; justify-content: center; border-radius: 0; background: transparent; border-top: 1px solid var(--wb-sep); margin-top: 8px; padding: 8px 0 0; color: var(--wb-text); gap: 4px; }
  .summary span { color: var(--wb-polish-muted); font-size: 12px; }
  .summary strong { font-size: 14px; font-weight: 600; }
  .summary.invalid { color: var(--wb-danger); background: transparent; }

</style>
