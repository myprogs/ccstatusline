import type { WidgetItem } from '../types/Widget';

import { WEEKLY_MODEL_USAGE_BUCKETS } from './usage-types';

export type UsageApiProvider = 'anthropic' | 'kimi' | 'openrouter' | 'other';

const ANTHROPIC_USAGE_WIDGET_TYPES = new Set<string>([
    'session-usage',
    'weekly-usage',
    'block-timer',
    'reset-timer',
    'weekly-reset-timer',
    'fable-reset-timer',
    'extra-usage-utilization',
    'extra-usage-remaining',
    'extra-usage-used',
    ...WEEKLY_MODEL_USAGE_BUCKETS.map(bucket => bucket.widgetType)
]);

export const OPENROUTER_BALANCE_WIDGET_TYPES = new Set<string>([
    'openrouter-balance'
]);

export const KIMI_USAGE_WIDGET_TYPES = new Set<string>([
    'kimi-session-usage',
    'kimi-session-reset-timer',
    'kimi-monthly-usage',
    'kimi-monthly-reset-timer'
]);

export function getUsageApiProvider(env: NodeJS.ProcessEnv = process.env): UsageApiProvider {
    const baseUrl = env.ANTHROPIC_BASE_URL?.trim();
    if (!baseUrl) {
        return 'anthropic';
    }

    try {
        const hostname = new URL(baseUrl).hostname.toLowerCase();
        if (hostname === 'api.kimi.ai' || hostname === 'api.kimi.com') {
            return 'kimi';
        }
        if (hostname === 'openrouter.ai') {
            return 'openrouter';
        }
        if (hostname === 'api.anthropic.com') {
            return 'anthropic';
        }
    } catch {
        return 'other';
    }

    return 'other';
}

export function isKimiApiProvider(env: NodeJS.ProcessEnv = process.env): boolean {
    return getUsageApiProvider(env) === 'kimi';
}

export function isOpenRouterApiProvider(env: NodeJS.ProcessEnv = process.env): boolean {
    return getUsageApiProvider(env) === 'openrouter';
}

function getExplicitProvider(item: WidgetItem): Exclude<UsageApiProvider, 'other'> | undefined {
    const provider = item.metadata?.provider;
    if (provider === 'kimi') {
        return 'kimi';
    }
    if (provider === 'openrouter') {
        return 'openrouter';
    }
    if (provider === 'anthropic' || provider === 'claude') {
        return 'anthropic';
    }
    return undefined;
}

function getRequiredProvider(item: WidgetItem): Exclude<UsageApiProvider, 'other'> | undefined {
    const explicitProvider = getExplicitProvider(item);
    if (explicitProvider) {
        return explicitProvider;
    }
    if (KIMI_USAGE_WIDGET_TYPES.has(item.type)) {
        return 'kimi';
    }
    if (OPENROUTER_BALANCE_WIDGET_TYPES.has(item.type)) {
        return 'openrouter';
    }
    if (ANTHROPIC_USAGE_WIDGET_TYPES.has(item.type)) {
        return 'anthropic';
    }
    return undefined;
}

export function filterUsageProviderWidgets(lines: WidgetItem[][], env: NodeJS.ProcessEnv = process.env): WidgetItem[][] {
    const provider = getUsageApiProvider(env);
    return lines.map(line => line.filter((item) => {
        const requiredProvider = getRequiredProvider(item);
        return requiredProvider === undefined || requiredProvider === provider;
    }));
}
