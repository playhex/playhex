const DAY = 86400 * 1000;

export const CHEAT_FLAG_DEFAULT_DAYS = 182;
export const CHEAT_FLAG_MAX_DAYS = 365;

export const cheatFlagEndsAt = (days: number, now = new Date()): Date => new Date(now.getTime() + days * DAY);

/**
 * Public data about a player currently flagged as cheater.
 * Reason is not included, only sent to the cheater.
 */
export type PlayerCheatFlag = {
    endsAt: Date;
    restricted: boolean;
};

/**
 * Cheat flag as seen by the flagged player, with reason.
 */
export type OwnPlayerCheat = {
    reason: string;
    restricted: boolean;
    createdAt: Date;
    endsAt: Date;
    gamePublicId: null | string;
};
