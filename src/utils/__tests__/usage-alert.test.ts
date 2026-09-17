import {
    describe,
    expect,
    it
} from 'vitest';

import {
    formatUsageAlertMessage,
    resolveAlertSound
} from '../usage-alert';
import type { ValueAlert } from '../value-thresholds';

function alert(overrides: Partial<ValueAlert> = {}): ValueAlert {
    return { type: 'fable-weekly-usage', label: 'Weekly Fable Usage', value: 91, level: 90, ...overrides };
}

describe('resolveAlertSound', () => {
    it('falls back from the column sound to the env var to the default', () => {
        expect(resolveAlertSound(alert({ columnSound: 'Ping' }), {})).toBe('/System/Library/Sounds/Ping.aiff');
        expect(resolveAlertSound(alert(), { CCSTATUSLINE_ALERT_SOUND: 'Funk' })).toBe('/System/Library/Sounds/Funk.aiff');
        expect(resolveAlertSound(alert(), {})).toBe('/System/Library/Sounds/Sosumi.aiff');
    });

    it('uses a distinct sound once the limit is exhausted, even over the column sound', () => {
        const exhausted = alert({ value: 100, level: 100, columnSound: 'Ping' });
        expect(resolveAlertSound(exhausted, {})).toBe('/System/Library/Sounds/Basso.aiff');
        expect(resolveAlertSound(exhausted, { CCSTATUSLINE_EXHAUSTED_SOUND: 'Hero' })).toBe('/System/Library/Sounds/Hero.aiff');
    });

    it('lets a level name its own sound, including a file path', () => {
        expect(resolveAlertSound(alert({ level: 100, levelSound: 'Glass' }), {})).toBe('/System/Library/Sounds/Glass.aiff');
        expect(resolveAlertSound(alert({ levelSound: '/tmp/beep.wav', columnSound: 'Ping' }), {})).toBe('/tmp/beep.wav');
    });

    it('is silenced by "off"', () => {
        expect(resolveAlertSound(alert({ columnSound: 'off' }), {})).toBeNull();
        expect(resolveAlertSound(alert(), { CCSTATUSLINE_ALERT_SOUND: 'OFF' })).toBeNull();
    });
});

describe('formatUsageAlertMessage', () => {
    it('lists every alerting column and marks exhausted ones', () => {
        expect(formatUsageAlertMessage([
            alert({ label: 'Session Usage', value: 95.4 }),
            alert({ value: 100, level: 100 })
        ])).toBe('⚠ Limits running low: Session Usage 95% · Weekly Fable Usage 100% (exhausted)');
    });
});
