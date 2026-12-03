import assert from 'assert';
import { readFileSync } from 'fs';
import { before, describe, it } from 'mocha';
import i18next from 'i18next';
import { subDays, subMonths } from 'date-fns';
import { donorTotalMonths, formatDonorStreak, formatDonorTotal } from '../donorDuration.js';

type DonorPlayer = Parameters<typeof formatDonorStreak>[0];

const now = new Date();

// 10 more days to stay away from month boundaries
const monthsAgo = (months: number): Date => subDays(subMonths(now, months), 10);

const activeDonor = (streakMonths: number, alreadyDonatedMonths: number, settings: Partial<DonorPlayer> = {}): DonorPlayer => ({
    isDonorSince: monthsAgo(streakMonths),
    alreadyDonatedMonths,
    showDonorSince: null,
    ...settings,
});

const formerDonor = (alreadyDonatedMonths: number, settings: Partial<DonorPlayer> = {}): DonorPlayer => ({
    isDonorSince: null,
    alreadyDonatedMonths,
    showDonorSince: null,
    ...settings,
});

describe('donorDuration', () => {
    before(async () => {
        const en = JSON.parse(readFileSync(new URL('../../../shared/app/i18n/locales/en.json', import.meta.url), 'utf-8')) as object;

        await i18next.init({ lng: 'en', resources: { en: { translation: en } }, interpolation: { escapeValue: false } });
    });

    describe('donorTotalMonths', () => {
        it('adds current streak to previous periods', () => {
            assert.strictEqual(donorTotalMonths(activeDonor(5, 9)), 14);
            assert.strictEqual(donorTotalMonths(activeDonor(0, 3)), 3);
            assert.strictEqual(donorTotalMonths(formerDonor(7)), 7);
            assert.strictEqual(donorTotalMonths(formerDonor(0)), 0);
        });
    });

    describe('formatDonorStreak', () => {
        it('shows nothing for non donors', () => {
            assert.strictEqual(formatDonorStreak(formerDonor(0)), null);
            assert.strictEqual(formatDonorStreak(formerDonor(12)), null);
        });

        it('shows streak by default, hides it only when player chose to', () => {
            assert.strictEqual(formatDonorStreak(activeDonor(5, 0, { showDonorSince: null })), 'Donor · 5 months in a row!');
            assert.strictEqual(formatDonorStreak(activeDonor(5, 0, { showDonorSince: true })), 'Donor · 5 months in a row!');
            assert.strictEqual(formatDonorStreak(activeDonor(5, 0, { showDonorSince: false })), null);
        });

        it('shows current streak only, not previous periods', () => {
            assert.strictEqual(formatDonorStreak(activeDonor(5, 9)), 'Donor · 5 months in a row!');
        });

        it('shows new donor during first month', () => {
            assert.strictEqual(formatDonorStreak({ isDonorSince: subDays(now, 5), alreadyDonatedMonths: 0 }), 'New donor!');
        });

        it('shows back as a donor during first month when donated before', () => {
            assert.strictEqual(formatDonorStreak({ isDonorSince: subDays(now, 5), alreadyDonatedMonths: 2 }), 'Back as a donor!');
        });
    });

    describe('formatDonorTotal', () => {
        it('shows nothing without previous periods', () => {
            assert.strictEqual(formatDonorTotal(formerDonor(0)), null);
            assert.strictEqual(formatDonorTotal(activeDonor(5, 0)), null);
        });

        it('hides total when player chose to', () => {
            assert.strictEqual(formatDonorTotal(activeDonor(5, 9, { showDonorSince: false })), null);
            assert.strictEqual(formatDonorTotal(formerDonor(12, { showDonorSince: false })), null);
        });

        it('shows total including current streak for current donors', () => {
            assert.strictEqual(formatDonorTotal(activeDonor(5, 9)), '14 months of support in total');
            assert.strictEqual(formatDonorTotal({ isDonorSince: subDays(now, 5), alreadyDonatedMonths: 1 }), '1 month of support in total');
        });

        it('shows past total for former donors', () => {
            assert.strictEqual(formatDonorTotal(formerDonor(14)), 'Supported PlayHex for 14 months');
            assert.strictEqual(formatDonorTotal(formerDonor(1)), 'Supported PlayHex for 1 month');
        });
    });
});
