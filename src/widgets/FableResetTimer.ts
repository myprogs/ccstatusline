import type { UsageData } from '../utils/usage';
import { resolveFableUsageWindow } from '../utils/usage';
import type { UsageWindowMetrics } from '../utils/usage-types';

import { WeeklyResetTimerWidget } from './WeeklyResetTimer';

export class FableResetTimerWidget extends WeeklyResetTimerWidget {
    override getDescription(): string { return 'Shows time remaining until Fable weekly usage reset'; }
    override getDisplayName(): string { return 'Fable Reset Timer'; }

    protected override getLabelBase(): string { return 'Fable Reset'; }

    protected override resolveWindow(usageData: UsageData): UsageWindowMetrics | null {
        return resolveFableUsageWindow(usageData);
    }

    protected override getResetAt(usageData: UsageData): string | undefined {
        return usageData.fableResetAt ?? usageData.weeklyResetAt;
    }
}
