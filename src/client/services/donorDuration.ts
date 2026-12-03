import { differenceInMonths, formatDuration } from 'date-fns';
import { t as i18nextT, type TFunction } from 'i18next';
import type Player from '../../shared/app/models/Player.js';

type DonorPlayer = Pick<Player, 'isDonorSince' | 'alreadyDonatedMonths' | 'showDonorSince'>;

/**
 * Full months of current streak, or null when not donating.
 */
export const donorStreakMonths = (player: DonorPlayer): null | number => player.isDonorSince
    ? Math.max(0, differenceInMonths(new Date(), player.isDonorSince))
    : null
;

/**
 * Previous periods plus current streak.
 */
export const donorTotalMonths = (player: DonorPlayer): number =>
    (player.alreadyDonatedMonths ?? 0) + (donorStreakMonths(player) ?? 0);

const formatMonths = (months: number): string => formatDuration({ months });

/**
 * Current streak only: "Donor · 3 months in a row!", "New donor!", "Back as a donor!".
 * Null when player does not show it.
 * Pass t from useTranslation() to rerender on language change.
 */
export const formatDonorStreak = (player: DonorPlayer, t: TFunction = i18nextT): null | string => {
    const streak = donorStreakMonths(player);

    if (streak === null || player.showDonorSince === false) {
        return null;
    }

    if (streak > 0) {
        return t('player_popover.donor_since', { duration: formatMonths(streak) });
    }

    return player.alreadyDonatedMonths
        ? t('player_popover.donor_again_this_month')
        : t('player_popover.donor_since_this_month');
};

/**
 * Total including previous periods, for current donors: "14 months of support in total", former: "Supported PlayHex for 14 months".
 * Shown only when there are previous periods.
 */
export const formatDonorTotal = (player: DonorPlayer, t: TFunction = i18nextT): null | string => {
    if (!player.alreadyDonatedMonths || player.showDonorSince === false) {
        return null;
    }

    return t(player.isDonorSince ? 'donor_profile.total' : 'donor_profile.past_total', {
        total: formatMonths(donorTotalMonths(player)),
    });
};
