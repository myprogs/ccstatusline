import type { KimiUsageData } from './kimi-usage-fetch';
import type { UsageWindowMetrics } from './usage-types';
import { getUsageWindowFromResetAt } from './usage-windows';

export function resolveKimiSessionUsageWindow(data: KimiUsageData, nowMs = Date.now()): UsageWindowMetrics | null {
    return data.sessionResetAt ? getUsageWindowFromResetAt(data.sessionResetAt, nowMs) : null;
}

function getPreviousMonthlyReset(resetAt: Date): Date {
    const start = new Date(resetAt);
    start.setUTCDate(1);
    start.setUTCMonth(start.getUTCMonth() - 1);
    const daysInStartMonth = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 1, 0)).getUTCDate();
    start.setUTCDate(Math.min(resetAt.getUTCDate(), daysInStartMonth));
    return start;
}

export function getKimiMonthlyUsageWindowFromResetAt(monthlyResetAt: string | undefined, nowMs = Date.now()): UsageWindowMetrics | null {
    if (!monthlyResetAt) {
        return null;
    }

    const resetAtMs = Date.parse(monthlyResetAt);
    if (!Number.isFinite(resetAtMs) || !Number.isFinite(nowMs)) {
        return null;
    }

    const resetAt = new Date(resetAtMs);
    const durationMs = resetAtMs - getPreviousMonthlyReset(resetAt).getTime();
    if (durationMs <= 0) {
        return null;
    }

    const elapsedMs = Math.max(0, Math.min(durationMs, nowMs - (resetAtMs - durationMs)));
    const remainingMs = Math.max(0, resetAtMs - nowMs);
    const elapsedPercent = (elapsedMs / durationMs) * 100;
    return {
        sessionDurationMs: durationMs,
        elapsedMs,
        remainingMs,
        elapsedPercent,
        remainingPercent: 100 - elapsedPercent
    };
}

export function resolveKimiMonthlyUsageWindow(data: KimiUsageData, nowMs = Date.now()): UsageWindowMetrics | null {
    return getKimiMonthlyUsageWindowFromResetAt(data.monthlyResetAt, nowMs);
}
