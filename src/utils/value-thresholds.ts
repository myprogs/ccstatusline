import type { RenderContext } from '../types/RenderContext';
import type { WidgetItem } from '../types/Widget';

import { calculateContextPercentageMetrics } from './context-percentage';
import { WEEKLY_MODEL_USAGE_BUCKETS } from './usage-types';
import { getWidget } from './widgets';

// Value-based styling and alerts, configured per item through metadata so no
// settings-schema change is needed:
//   colorThresholds: "50:hex:FFC107,75:hex:FF8A3D,90:hex:FF4D4F"
//     The color of the highest threshold the value has reached replaces the
//     item's color; below the first threshold the configured color is kept.
//     "fg/bg" also sets a background ("100:hex:FFFFFF/hex:D32F2F"); either
//     side may be left empty. Works for any widget that exposes a number.
//   alertAt: "90" (or several levels, each optionally with its own sound:
//            "75,90,100:Basso")
//     One sound per column when its value reaches a level: live while a
//     session runs, and again for every column still above a level when a
//     session starts or resumes. Usage-limit widgets only.
//   alertSound: "Sosumi"
//     Per-column sound (macOS system sound name or a path to an audio file)
//     for levels that do not name their own.
// Values are always the *used* amount, regardless of an inverted display.
const COLOR_THRESHOLDS_KEY = 'colorThresholds';
const ALERT_AT_KEY = 'alertAt';
const ALERT_SOUND_KEY = 'alertSound';

// A column that sounded this recently is not repeated by the session-start
// announcement (the live check and the hook can fire back to back).
const RECENT_ALERT_MS = 20_000;

export interface ColorThreshold {
    min: number;
    color?: string;
    backgroundColor?: string;
}

export interface AlertLevel {
    min: number;
    sound?: string;
}

export interface ValueAlert {
    type: string;
    label: string;
    value: number;
    level: number;
    levelSound?: string;
    columnSound?: string;
}

export interface AlertStateEntry {
    reached: number;
    resetAt?: number;
    alertedAt: number;
}

export type AlertState = Record<string, AlertStateEntry>;

export interface ValueAlertEvaluation {
    alerts: ValueAlert[];
    state: AlertState;
    changed: boolean;
}

interface UsageValueSource {
    value: (context: RenderContext) => unknown;
    resetAt?: (context: RenderContext) => unknown;
}

function finiteNumber(value: unknown): number | undefined {
    return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

function parseTimestamp(value: unknown): number | undefined {
    if (typeof value !== 'string') {
        return undefined;
    }
    return finiteNumber(Date.parse(value));
}

// Usage limits are account-wide and live in a reset window, which is what
// makes them safe to alert on. Percent widgets predate Widget.getNumericValue,
// so values are resolved here by type rather than by editing every class.
const USAGE_VALUE_SOURCES: Record<string, UsageValueSource> = {
    'session-usage': {
        value: context => context.usageData?.sessionUsage,
        resetAt: context => context.usageData?.sessionResetAt
    },
    'weekly-usage': {
        value: context => context.usageData?.weeklyUsage,
        resetAt: context => context.usageData?.weeklyResetAt
    },
    ...Object.fromEntries(WEEKLY_MODEL_USAGE_BUCKETS.map((bucket): [string, UsageValueSource] => [
        bucket.widgetType,
        {
            value: context => context.usageData?.[bucket.usageField],
            resetAt: context => context.usageData?.[bucket.resetField] ?? context.usageData?.weeklyResetAt
        }
    ])),
    'extra-usage-utilization': { value: context => (context.usageData?.extraUsageEnabled === true ? context.usageData.extraUsageUtilization : undefined) },
    'kimi-session-usage': {
        value: context => context.kimiUsageData?.sessionUsage,
        resetAt: context => context.kimiUsageData?.sessionResetAt
    },
    'kimi-monthly-usage': {
        value: context => context.kimiUsageData?.monthlyUsage,
        resetAt: context => context.kimiUsageData?.monthlyResetAt
    }
};

export function getWidgetNumericValue(item: WidgetItem, context: RenderContext): number | null {
    const usageSource = USAGE_VALUE_SOURCES[item.type];
    if (usageSource) {
        return finiteNumber(usageSource.value(context)) ?? null;
    }

    if (item.type === 'context-percentage') {
        return finiteNumber(calculateContextPercentageMetrics(context)?.usedPercentage) ?? null;
    }

    return finiteNumber(getWidget(item.type)?.getNumericValue?.(context, item)) ?? null;
}

export function parseColorThresholds(spec: string | undefined): ColorThreshold[] {
    if (!spec) {
        return [];
    }

    const thresholds: ColorThreshold[] = [];
    for (const entry of spec.split(',')) {
        const separatorIndex = entry.indexOf(':');
        if (separatorIndex === -1) {
            continue;
        }

        const minText = entry.slice(0, separatorIndex).trim();
        const [color = '', backgroundColor = ''] = entry.slice(separatorIndex + 1).split('/').map(part => part.trim());
        const min = Number(minText);
        if (minText === '' || !Number.isFinite(min) || (color === '' && backgroundColor === '')) {
            continue;
        }
        thresholds.push({
            min,
            ...(color === '' ? {} : { color }),
            ...(backgroundColor === '' ? {} : { backgroundColor })
        });
    }

    return thresholds.sort((a, b) => a.min - b.min);
}

export function resolveThreshold(value: number, thresholds: ColorThreshold[]): ColorThreshold | undefined {
    let reached: ColorThreshold | undefined;
    for (const threshold of thresholds) {
        if (value >= threshold.min) {
            reached = threshold;
        }
    }
    return reached;
}

// Returns items with their colors swapped for the reached threshold's. Done
// once up front so every renderer path (plain, powerline, inherited separator
// colors) sees the same resolved colors.
export function applyColorThresholds(lines: WidgetItem[][], context: RenderContext): WidgetItem[][] {
    return lines.map(line => line.map((item) => {
        const thresholds = parseColorThresholds(item.metadata?.[COLOR_THRESHOLDS_KEY]);
        if (thresholds.length === 0) {
            return item;
        }

        const value = getWidgetNumericValue(item, context);
        const reached = value === null ? undefined : resolveThreshold(value, thresholds);
        if (!reached) {
            return item;
        }

        const { color, backgroundColor } = reached;
        return {
            ...item,
            ...(color === undefined ? {} : { color }),
            ...(backgroundColor === undefined ? {} : { backgroundColor })
        };
    }));
}

export function getAlertLevels(item: WidgetItem): AlertLevel[] {
    if (!(item.type in USAGE_VALUE_SOURCES)) {
        return [];
    }

    const levels: AlertLevel[] = [];
    for (const entry of (item.metadata?.[ALERT_AT_KEY] ?? '').split(',')) {
        const [minText = '', ...soundParts] = entry.split(':');
        const min = Number(minText.trim());
        if (minText.trim() === '' || !Number.isFinite(min)) {
            continue;
        }

        const sound = soundParts.join(':').trim();
        levels.push(sound === '' ? { min } : { min, sound });
    }

    return levels.sort((a, b) => a.min - b.min);
}

export function hasAlertItems(lines: WidgetItem[][]): boolean {
    return lines.some(line => line.some(item => getAlertLevels(item).length > 0));
}

// Decides which columns should sound and what the persisted state becomes.
//   live (announceAll false): a column sounds once per level it newly reaches.
//   session start/resume (announceAll true): every column above a level sounds.
// Within a reset window usage only grows, so a reached level is forgotten only
// once that window's reset time passes -- never because a value looks lower,
// which is what an idle session's stale status JSON reports. For the same
// reason data from an already-expired window is ignored outright.
export function evaluateValueAlerts(
    lines: WidgetItem[][],
    context: RenderContext,
    state: AlertState,
    now: number,
    options: { announceAll: boolean }
): ValueAlertEvaluation {
    const next: AlertState = { ...state };
    const alerts: ValueAlert[] = [];
    const seenTypes = new Set<string>();
    let changed = false;

    for (const item of lines.flat()) {
        const levels = getAlertLevels(item);
        const source = USAGE_VALUE_SOURCES[item.type];
        if (levels.length === 0 || !source || seenTypes.has(item.type)) {
            continue;
        }
        seenTypes.add(item.type);

        const value = finiteNumber(source.value(context));
        if (value === undefined) {
            continue;
        }

        const resetAt = parseTimestamp(source.resetAt?.(context));
        if (resetAt !== undefined && resetAt <= now) {
            continue;
        }

        let entry = next[item.type];
        if (entry?.resetAt !== undefined && now >= entry.resetAt) {
            Reflect.deleteProperty(next, item.type);
            entry = undefined;
            changed = true;
        }

        const reachedLevel = levels.filter(level => value >= level.min).pop();
        const reached = reachedLevel?.min;

        // Without a known window the only reset signal left is the value dropping.
        if (entry && entry.resetAt === undefined && (reached === undefined || reached < entry.reached)) {
            if (reached === undefined) {
                Reflect.deleteProperty(next, item.type);
                entry = undefined;
            } else {
                entry = { ...entry, reached };
                next[item.type] = entry;
            }
            changed = true;
        }

        if (reached === undefined) {
            continue;
        }

        const isNewLevel = !entry || reached > entry.reached;
        const soundedRecently = entry !== undefined && now - entry.alertedAt < RECENT_ALERT_MS;
        if (!isNewLevel && (!options.announceAll || soundedRecently)) {
            continue;
        }

        alerts.push({
            type: item.type,
            label: getWidget(item.type)?.getDisplayName() ?? item.type,
            value,
            level: reached,
            levelSound: reachedLevel?.sound,
            columnSound: item.metadata?.[ALERT_SOUND_KEY]?.trim()
        });
        next[item.type] = {
            reached: Math.max(reached, entry?.reached ?? reached),
            resetAt: resetAt ?? entry?.resetAt,
            alertedAt: now
        };
        changed = true;
    }

    return { alerts, state: next, changed };
}
