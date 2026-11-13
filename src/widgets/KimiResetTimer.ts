import type { RenderContext } from '../types/RenderContext';
import { getKimiMonthlyUsageWindowFromResetAt } from '../utils/kimi-usage-windows';
import type {
    UsageData,
    UsageWindowMetrics
} from '../utils/usage-types';
import { getUsageWindowFromResetAt } from '../utils/usage-windows';

import { BlockResetTimerWidget } from './BlockResetTimer';
import { WeeklyResetTimerWidget } from './WeeklyResetTimer';

export class KimiSessionResetTimerWidget extends BlockResetTimerWidget {
    override getDescription(): string { return 'Shows time remaining until the Kimi five-hour usage reset'; }
    override getDisplayName(): string { return 'Kimi 5h Reset Timer'; }

    protected override getLabelBase(): string { return 'Kimi 5h Reset'; }

    protected override getUsageData(context: RenderContext): UsageData {
        return {
            sessionResetAt: context.kimiUsageData?.sessionResetAt,
            error: context.kimiUsageData?.error
        };
    }

    protected override resolveWindow(usageData: UsageData): UsageWindowMetrics | null {
        return getUsageWindowFromResetAt(usageData.sessionResetAt);
    }
}

export class KimiMonthlyResetTimerWidget extends WeeklyResetTimerWidget {
    override getDescription(): string { return 'Shows time remaining until the Kimi monthly usage reset'; }
    override getDisplayName(): string { return 'Kimi Monthly Reset Timer'; }

    protected override getLabelBase(): string { return 'Kimi Month Reset'; }

    protected override getUsageData(context: RenderContext): UsageData {
        return {
            weeklyResetAt: context.kimiUsageData?.monthlyResetAt,
            error: context.kimiUsageData?.error
        };
    }

    protected override resolveWindow(usageData: UsageData): UsageWindowMetrics | null {
        return getKimiMonthlyUsageWindowFromResetAt(usageData.weeklyResetAt);
    }
}
