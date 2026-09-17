import {
    describe,
    expect,
    it
} from 'vitest';

import type { RenderContext } from '../../types/RenderContext';
import type { WidgetItem } from '../../types/Widget';
import {
    applyColorThresholds,
    evaluateValueAlerts,
    getAlertLevels,
    getWidgetNumericValue,
    hasAlertItems,
    parseColorThresholds,
    resolveThreshold
} from '../value-thresholds';

const NOW = Date.parse('2026-09-17T12:00:00Z');
const NEXT_RESET = '2026-09-21T14:00:00Z';
const THRESHOLDS = '50:hex:FFC107,75:hex:FF8A3D,90:hex:FF4D4F';

function fable(metadata: Record<string, string>): WidgetItem {
    return { id: 'fable', type: 'fable-weekly-usage', color: 'brightMagenta', metadata };
}

function usage(fableUsage: number, fableResetAt: string = NEXT_RESET): RenderContext {
    return { usageData: { fableUsage, fableResetAt } };
}

describe('color thresholds', () => {
    it('parses, sorts and skips malformed entries', () => {
        expect(parseColorThresholds(' 90:red , 50:hex:FFC107,oops,:blue,x:green,75: ')).toEqual([
            { min: 50, color: 'hex:FFC107' },
            { min: 90, color: 'red' }
        ]);
        expect(parseColorThresholds(undefined)).toEqual([]);
    });

    it('parses an optional background after a slash', () => {
        expect(parseColorThresholds('100:hex:FFFFFF/hex:D32F2F, 90:red, 95:/yellow, 99:/')).toEqual([
            { min: 90, color: 'red' },
            { min: 95, backgroundColor: 'yellow' },
            { min: 100, color: 'hex:FFFFFF', backgroundColor: 'hex:D32F2F' }
        ]);
    });

    it('picks the highest reached threshold, inclusive of its boundary', () => {
        const thresholds = parseColorThresholds(THRESHOLDS);
        expect(resolveThreshold(49.9, thresholds)).toBeUndefined();
        expect(resolveThreshold(50, thresholds)?.color).toBe('hex:FFC107');
        expect(resolveThreshold(74.9, thresholds)?.color).toBe('hex:FFC107');
        expect(resolveThreshold(75, thresholds)?.color).toBe('hex:FF8A3D');
        expect(resolveThreshold(89.9, thresholds)?.color).toBe('hex:FF8A3D');
        expect(resolveThreshold(90, thresholds)?.color).toBe('hex:FF4D4F');
        expect(resolveThreshold(100, thresholds)?.color).toBe('hex:FF4D4F');
    });

    it('keeps the configured color below the first threshold and without data', () => {
        const item = fable({ colorThresholds: THRESHOLDS });
        expect(applyColorThresholds([[item]], usage(44))[0]?.[0]).toBe(item);
        expect(applyColorThresholds([[item]], {})[0]?.[0]).toBe(item);
    });

    it('swaps the color once a threshold is reached without mutating the item', () => {
        const item = fable({ colorThresholds: THRESHOLDS });
        const result = applyColorThresholds([[item]], usage(82))[0]?.[0];
        expect(result?.color).toBe('hex:FF8A3D');
        expect(result?.backgroundColor).toBeUndefined();
        expect(item.color).toBe('brightMagenta');
    });

    it('applies a threshold background and leaves it alone below that threshold', () => {
        const item = fable({ colorThresholds: `${THRESHOLDS},100:hex:FFFFFF/hex:D32F2F` });
        expect(applyColorThresholds([[item]], usage(100))[0]?.[0]).toMatchObject({ color: 'hex:FFFFFF', backgroundColor: 'hex:D32F2F' });
        expect(applyColorThresholds([[item]], usage(99))[0]?.[0]?.backgroundColor).toBeUndefined();
    });

    it('resolves values for every usage column and the context percentage', () => {
        const context: RenderContext = {
            usageData: { sessionUsage: 36, weeklyUsage: 24, weeklySonnetUsage: 5, extraUsageEnabled: false, extraUsageUtilization: 80 },
            data: { context_window: { used_percentage: 61 } }
        };
        expect(getWidgetNumericValue({ id: '1', type: 'session-usage' }, context)).toBe(36);
        expect(getWidgetNumericValue({ id: '2', type: 'weekly-usage' }, context)).toBe(24);
        expect(getWidgetNumericValue({ id: '3', type: 'weekly-sonnet-usage' }, context)).toBe(5);
        expect(getWidgetNumericValue({ id: '4', type: 'extra-usage-utilization' }, context)).toBeNull();
        expect(getWidgetNumericValue({ id: '5', type: 'context-percentage' }, context)).toBe(61);
        expect(getWidgetNumericValue({ id: '6', type: 'model' }, context)).toBeNull();
    });
});

describe('alert levels', () => {
    it('parses one or several levels and ignores non-usage widgets', () => {
        expect(getAlertLevels(fable({ alertAt: '90' }))).toEqual([{ min: 90 }]);
        expect(getAlertLevels(fable({ alertAt: '90, 75,nope,:Ping' }))).toEqual([{ min: 75 }, { min: 90 }]);
        expect(getAlertLevels(fable({ alertAt: '100: Basso ,90' }))).toEqual([{ min: 90 }, { min: 100, sound: 'Basso' }]);
        expect(getAlertLevels(fable({}))).toEqual([]);
        expect(getAlertLevels({ id: 'ctx', type: 'context-percentage', metadata: { alertAt: '90' } })).toEqual([]);
        expect(hasAlertItems([[fable({ alertAt: '90' })]])).toBe(true);
        expect(hasAlertItems([[fable({})]])).toBe(false);
    });
});

describe('evaluateValueAlerts', () => {
    const lines = [[fable({ alertAt: '75,90', alertSound: 'Ping' })]];

    it('stays silent below the first level', () => {
        const result = evaluateValueAlerts(lines, usage(74), {}, NOW, { announceAll: false });
        expect(result.alerts).toEqual([]);
        expect(result.changed).toBe(false);
    });

    it('sounds once per newly reached level while live', () => {
        const first = evaluateValueAlerts(lines, usage(76), {}, NOW, { announceAll: false });
        expect(first.alerts).toEqual([
            { type: 'fable-weekly-usage', label: 'Weekly Fable Usage', value: 76, level: 75, levelSound: undefined, columnSound: 'Ping' }
        ]);
        expect(first.state['fable-weekly-usage']).toEqual({ reached: 75, resetAt: Date.parse(NEXT_RESET), alertedAt: NOW });

        const repeat = evaluateValueAlerts(lines, usage(80), first.state, NOW + 60_000, { announceAll: false });
        expect(repeat.alerts).toEqual([]);
        expect(repeat.changed).toBe(false);

        const next = evaluateValueAlerts(lines, usage(91), first.state, NOW + 120_000, { announceAll: false });
        expect(next.alerts.map(alert => alert.level)).toEqual([90]);
        expect(next.state['fable-weekly-usage']?.reached).toBe(90);
    });

    it('does not re-arm on a stale lower value inside the same window', () => {
        const state = { 'fable-weekly-usage': { reached: 90, resetAt: Date.parse(NEXT_RESET), alertedAt: NOW } };
        const stale = evaluateValueAlerts(lines, usage(60), state, NOW + 60_000, { announceAll: false });
        expect(stale.alerts).toEqual([]);
        expect(stale.state).toEqual(state);

        const fresh = evaluateValueAlerts(lines, usage(92), stale.state, NOW + 120_000, { announceAll: false });
        expect(fresh.alerts).toEqual([]);
    });

    it('carries the sound of the level that was reached', () => {
        const withExhausted = [[fable({ alertAt: '90,100:Hero' })]];
        const state = { 'fable-weekly-usage': { reached: 90, resetAt: Date.parse(NEXT_RESET), alertedAt: NOW - 3_600_000 } };
        const result = evaluateValueAlerts(withExhausted, usage(100), state, NOW, { announceAll: false });
        expect(result.alerts).toMatchObject([{ level: 100, levelSound: 'Hero' }]);
    });

    it('ignores data from a window that already expired', () => {
        const result = evaluateValueAlerts(lines, usage(95, '2026-09-14T14:00:00Z'), {}, NOW, { announceAll: false });
        expect(result.alerts).toEqual([]);
        expect(result.changed).toBe(false);
    });

    it('re-arms after the window resets', () => {
        const state = { 'fable-weekly-usage': { reached: 90, resetAt: NOW - 1000, alertedAt: NOW - 86_400_000 } };
        const afterReset = evaluateValueAlerts(lines, usage(3, '2026-09-24T12:00:00Z'), state, NOW, { announceAll: false });
        expect(afterReset.alerts).toEqual([]);
        expect(afterReset.state).toEqual({});
        expect(afterReset.changed).toBe(true);

        const crossedAgain = evaluateValueAlerts(lines, usage(77, '2026-09-24T12:00:00Z'), afterReset.state, NOW, { announceAll: false });
        expect(crossedAgain.alerts.map(alert => alert.level)).toEqual([75]);
    });

    it('falls back to the value dropping when no reset time is known', () => {
        const extra: WidgetItem[][] = [[{ id: 'extra', type: 'extra-usage-utilization', metadata: { alertAt: '80' } }]];
        const context = (value: number): RenderContext => ({ usageData: { extraUsageEnabled: true, extraUsageUtilization: value } });

        const crossed = evaluateValueAlerts(extra, context(85), {}, NOW, { announceAll: false });
        expect(crossed.alerts).toHaveLength(1);

        const dropped = evaluateValueAlerts(extra, context(10), crossed.state, NOW + 1000, { announceAll: false });
        expect(dropped.state).toEqual({});

        const again = evaluateValueAlerts(extra, context(85), dropped.state, NOW + 2000, { announceAll: false });
        expect(again.alerts).toHaveLength(1);
    });

    it('announces every column above a level on session start, one alert per column', () => {
        const allLines: WidgetItem[][] = [[
            { id: 's', type: 'session-usage', metadata: { alertAt: '90' } },
            { id: 'w', type: 'weekly-usage', metadata: { alertAt: '90' } },
            fable({ alertAt: '90' }),
            fable({ alertAt: '90' })
        ]];
        const context: RenderContext = {
            usageData: {
                sessionUsage: 95,
                sessionResetAt: '2026-09-17T15:00:00Z',
                weeklyUsage: 40,
                weeklyResetAt: NEXT_RESET,
                fableUsage: 91
            }
        };
        const state = { 'session-usage': { reached: 90, resetAt: Date.parse('2026-09-17T15:00:00Z'), alertedAt: NOW - 3_600_000 } };

        const result = evaluateValueAlerts(allLines, context, state, NOW, { announceAll: true });
        expect(result.alerts.map(alert => alert.type)).toEqual(['session-usage', 'fable-weekly-usage']);
        // The Fable bucket has no reset time of its own here and borrows the weekly one.
        expect(result.state['fable-weekly-usage']?.resetAt).toBe(Date.parse(NEXT_RESET));
    });

    it('does not repeat a column on session start that sounded moments ago', () => {
        const state = { 'fable-weekly-usage': { reached: 90, resetAt: Date.parse(NEXT_RESET), alertedAt: NOW - 5000 } };
        const result = evaluateValueAlerts(lines, usage(93), state, NOW, { announceAll: true });
        expect(result.alerts).toEqual([]);
    });
});
