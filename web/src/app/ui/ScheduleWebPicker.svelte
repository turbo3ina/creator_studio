<script lang="ts">
  import { onMount } from "svelte";
  import ChevronDown from "@lucide/svelte/icons/chevron-down";
  import {
    evaluateScheduleInput,
    formatLocalDate,
    pad2,
    resolveInitialScheduleDate,
  } from "../../shared/lib/scheduleDate";

  let {
    when = $bindable(""),
    colorScheme,
  }: {
    when: string;
    colorScheme?: "light" | "dark";
  } = $props();

  const HOURS = Array.from({ length: 24 }, (_, i) => pad2(i));
  const MINUTES = Array.from({ length: 60 }, (_, i) => pad2(i));

  const fullFormatter = new Intl.DateTimeFormat("ru-RU", {
    dateStyle: "long",
    timeStyle: "short",
  });

  const initial = resolveInitialScheduleDate(when);
  let dateValue = $state(formatLocalDate(initial));
  let hourValue = $state(pad2(initial.getHours()));
  let minuteValue = $state(pad2(initial.getMinutes()));
  let currentTime = $state(Date.now());

  const todayDate = $derived(formatLocalDate(new Date(currentTime)));
  const timeValue = $derived(`${hourValue}:${minuteValue}`);
  const evaluation = $derived(evaluateScheduleInput(dateValue, timeValue, currentTime));

  $effect(() => {
    when = evaluation.valid ? evaluation.value : "";
  });

  onMount(() => {
    const timer = setInterval(() => {
      currentTime = Date.now();
    }, 1000);
    return () => clearInterval(timer);
  });
</script>

<div class="schedule-picker" data-vaul-no-drag data-color-scheme={colorScheme}>
  <div class="native-fields">
    <label class="field-group">
      <span>Дата</span>
      <input
        type="date"
        class={["native-input", !evaluation.valid && "invalid"]}
        min={todayDate}
        bind:value={dateValue}
        onpointerdown={(event) => event.stopPropagation()}
        required
      />
    </label>

    <div class="field-group" role="group" aria-labelledby="schedule-time-label">
      <span id="schedule-time-label">Время</span>
      <div class="time-row">
        <div class="time-select-wrap">
          <select
            class={["time-select", !evaluation.valid && "invalid"]}
            aria-label="Часы"
            bind:value={hourValue}
            onpointerdown={(event) => event.stopPropagation()}
          >
            {#each HOURS as hour (hour)}
              <option value={hour}>{hour}</option>
            {/each}
          </select>
          <span class="select-chevron" aria-hidden="true">
            <ChevronDown size={14} strokeWidth={2} />
          </span>
        </div>

        <span class="time-sep" aria-hidden="true">:</span>

        <div class="time-select-wrap">
          <select
            class={["time-select", !evaluation.valid && "invalid"]}
            aria-label="Минуты"
            bind:value={minuteValue}
            onpointerdown={(event) => event.stopPropagation()}
          >
            {#each MINUTES as minute (minute)}
              <option value={minute}>{minute}</option>
            {/each}
          </select>
          <span class="select-chevron" aria-hidden="true">
            <ChevronDown size={14} strokeWidth={2} />
          </span>
        </div>
      </div>
    </div>
  </div>

  <div class={["summary", !evaluation.valid && "invalid"]} aria-live="polite">
    {#if evaluation.valid && evaluation.date}
      <span>Пост будет опубликован</span>
      <strong>{fullFormatter.format(evaluation.date)}</strong>
    {:else if !dateValue}
      <strong>Укажите дату и время публикации</strong>
    {:else}
      <strong>Выберите доступное время в будущем</strong>
    {/if}
  </div>
</div>

<style>
  .schedule-picker {
    min-width: 0;
  }

  .native-fields {
    display: grid;
    grid-template-columns: minmax(0, 1.35fr) minmax(0, 1fr);
    gap: 8px;
  }

  @media (max-width: 320px) {
    .native-fields {
      grid-template-columns: 1fr;
    }
  }

  .field-group {
    display: flex;
    flex-direction: column;
    gap: 4px;
    min-width: 0;
    font-size: 12px;
    font-weight: 600;
    color: var(--wb-polish-muted, var(--wb-muted));
  }

  .native-input,
  .time-select {
    width: 100%;
    min-width: 0;
    min-height: 44px;
    border: 1px solid var(--wb-sep);
    border-radius: 8px;
    background: var(--wb-bg);
    color: var(--wb-text);
    font-size: 14px;
    font-weight: 400;
    font-variant-numeric: tabular-nums;
    outline: none;
    color-scheme: light dark;
    transition:
      border-color 140ms ease,
      background-color 140ms ease;
  }

  .native-input {
    padding: 10px 12px;
  }

  .time-row {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr);
    align-items: center;
    gap: 6px;
  }

  .time-select-wrap {
    position: relative;
    min-width: 0;
  }

  .time-select {
    appearance: none;
    -webkit-appearance: none;
    padding: 10px 28px 10px 12px;
    font-weight: 500;
    cursor: pointer;
  }

  .time-select option {
    background: var(--wb-surface);
    color: var(--wb-text);
  }

  .select-chevron {
    position: absolute;
    right: 9px;
    top: 50%;
    transform: translateY(-50%);
    display: grid;
    place-items: center;
    color: var(--wb-polish-muted, var(--wb-muted));
    pointer-events: none;
  }

  .time-sep {
    color: var(--wb-polish-muted, var(--wb-muted));
    font-size: 15px;
    font-weight: 600;
    user-select: none;
  }

  .schedule-picker[data-color-scheme="light"] .native-input,
  .schedule-picker[data-color-scheme="light"] .time-select {
    color-scheme: light;
  }

  .schedule-picker[data-color-scheme="dark"] .native-input,
  .schedule-picker[data-color-scheme="dark"] .time-select {
    color-scheme: dark;
  }

  .native-input:focus,
  .time-select:focus {
    border-color: var(--wb-accent);
  }

  .native-input.invalid,
  .time-select.invalid {
    border-color: color-mix(in srgb, var(--wb-danger) 55%, var(--wb-sep));
  }

  .native-input::-webkit-calendar-picker-indicator {
    cursor: pointer;
    opacity: 0.72;
    transition: opacity 140ms ease;
  }

  .native-input::-webkit-calendar-picker-indicator:hover {
    opacity: 1;
  }

  .summary {
    box-sizing: border-box;
    height: 66px;
    flex-shrink: 0;
    display: flex;
    flex-direction: column;
    justify-content: center;
    gap: 4px;
    margin-top: 10px;
    padding: 8px 0 0;
    border-top: 1px solid var(--wb-sep);
    color: var(--wb-text);
  }

  .summary span {
    color: var(--wb-polish-muted, var(--wb-muted));
    font-size: 12px;
  }

  .summary strong {
    font-size: 14px;
    font-weight: 600;
  }

  .summary.invalid {
    color: var(--wb-danger);
  }
</style>
