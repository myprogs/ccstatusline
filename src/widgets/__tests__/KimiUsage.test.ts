import {
    afterEach,
    describe,
    expect,
    it
} from 'vitest';

import type { RenderContext } from '../../types/RenderContext';
import { DEFAULT_SETTINGS } from '../../types/Settings';
import type { WidgetItem } from '../../types/Widget';
import {
    KimiMonthlyResetTimerWidget,
    KimiSessionResetTimerWidget
} from '../KimiResetTimer';
import {
    KimiMonthlyUsageWidget,
    KimiSessionUsageWidget
} from '../KimiUsage';

const originalBaseUrl = process.env.ANTHROPIC_BASE_URL;
const originalDateNow = Date.now;

function stubBaseUrl(key: string, value: string): void {
    process.env[key] = value;
}

function restoreBaseUrl(): void {
    if (originalBaseUrl === undefined) {
        delete process.env.ANTHROPIC_BASE_URL;
    } else {
        process.env.ANTHROPIC_BASE_URL = originalBaseUrl;
    }
}

function render(widget: KimiSessionUsageWidget | KimiMonthlyUsageWidget, item: WidgetItem, context: RenderContext): string | null {
    return widget.render(item, context, DEFAULT_SETTINGS);
}

describe('Kimi usage widgets', () => {
    afterEach(() => {
        restoreBaseUrl();
        Date.now = originalDateNow;
    });

    it('renders five-hour and monthly percentages', () => {
        stubBaseUrl('ANTHROPIC_BASE_URL', 'https://api.kimi.ai/coding/');
        const context: RenderContext = {
            kimiUsageData: {
                sessionUsage: 51.05,
                monthlyUsage: 2.78
            }
        };

        expect(render(new KimiSessionUsageWidget(), { id: '5h', type: 'kimi-session-usage', rawValue: true }, context)).toBe('51.0%');
        expect(render(new KimiMonthlyUsageWidget(), { id: 'month', type: 'kimi-monthly-usage' }, context)).toBe('Kimi Month: 2.8%');
    });

    it('supports remaining-percent display', () => {
        stubBaseUrl('ANTHROPIC_BASE_URL', 'https://api.kimi.ai/coding/');
        expect(render(new KimiSessionUsageWidget(), {
            id: '5h',
            type: 'kimi-session-usage',
            rawValue: true,
            metadata: { invert: 'true' }
        }, { kimiUsageData: { sessionUsage: 51.05 } })).toBe('49.0%');
    });

    it('renders nothing outside the Kimi API', () => {
        stubBaseUrl('ANTHROPIC_BASE_URL', 'https://api.anthropic.com');
        expect(render(new KimiSessionUsageWidget(), { id: '5h', type: 'kimi-session-usage' }, { kimiUsageData: { sessionUsage: 51.05 } })).toBeNull();
    });

    it('renders compact reset timers', () => {
        stubBaseUrl('ANTHROPIC_BASE_URL', 'https://api.kimi.ai/coding/');
        Date.now = () => Date.parse('2026-11-13T16:00:38Z');
        const context: RenderContext = {
            kimiUsageData: {
                sessionResetAt: '2026-11-13T17:26:38Z',
                monthlyResetAt: '2026-12-14T00:00:00Z'
            }
        };

        expect(new KimiSessionResetTimerWidget().render({
            id: '5h-reset',
            type: 'kimi-session-reset-timer',
            rawValue: true,
            metadata: { compact: 'true' }
        }, context, DEFAULT_SETTINGS)).toBe('1h26m');
        expect(new KimiMonthlyResetTimerWidget().render({
            id: 'month-reset',
            type: 'kimi-monthly-reset-timer',
            rawValue: true,
            metadata: { compact: 'true' }
        }, context, DEFAULT_SETTINGS)).toBe('30d7h59m');
    });
});
