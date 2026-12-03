import { Column, Entity, Index, JoinColumn, OneToOne, PrimaryGeneratedColumn, type Relation } from 'typeorm';
import { ColumnUUID } from '../custom-typeorm.js';
import { Expose, GROUP_DEFAULT as GROUP_DEFAULT, GROUP_ME } from '../class-transformer-custom.js';
import AIConfig from './AIConfig.js';
import { IsDate } from 'class-validator';
import { Transform, Type } from 'class-transformer';
import Rating from './Rating.js';
import { keysOf } from '../utils.js';
import type { PlayerPronouns } from '../playerPronouns.js';
import type { PlayerThemeId } from '../playerThemes.js';

const donorGroups = [GROUP_DEFAULT, 'rating', 'playerNotification', 'lobby', 'puzzle', 'player_moderation_action', 'channel'];

const isDonorInfoHidden = (player: Player, groups?: string[]): boolean =>
    player.showDonorSince === false && !groups?.includes(GROUP_ME);

@Entity()
@Index(keysOf<Player>()('isGuest', 'isBot', 'pseudo'))
@Index(keysOf<Player>()('avatarUpdatedAt'))
export default class Player
{
    @PrimaryGeneratedColumn()
    id?: number;

    /**
     * Used for displays
     */
    @Column({ length: 34, unique: true })
    @Expose({ groups: [GROUP_DEFAULT, 'rating', 'playerNotification', 'lobby', 'puzzle', 'player_moderation_action', 'channel'] })
    pseudo: string;

    /**
     * Used to identify a player
     */
    @ColumnUUID({ unique: true })
    @Expose({ groups: [GROUP_DEFAULT, 'ai_config', 'rating', 'playerNotification', 'lobby', 'puzzle', 'player_moderation_action', 'channel'] })
    publicId: string;

    /**
     * Show an italized "Guest" before pseudo
     */
    @Column({ default: false })
    @Expose({ groups: [GROUP_DEFAULT, 'rating', 'playerNotification', 'lobby', 'puzzle', 'player_moderation_action', 'channel'] })
    isGuest: boolean;

    /**
     * Used to know that we use an AI to generate moves. Show a robot icon before pseudo
     */
    @Column({ default: false })
    @Expose({ groups: [GROUP_DEFAULT, 'rating', 'playerNotification', 'lobby', 'puzzle'] })
    isBot: boolean;

    /**
     * Used for link to profile page, SGF file name
     */
    @Column({ length: 34, unique: true })
    @Expose({ groups: [GROUP_DEFAULT, 'rating', 'playerNotification', 'lobby', 'puzzle', 'channel'] })
    slug: string;

    /**
     * When player came on PlayHex for the first time.
     * In most case, this is the date of the creation of the guest session.
     * Displayed on profile page.
     */
    @Column({ default: () => 'current_timestamp()' })
    @Expose({ groups: [GROUP_DEFAULT, 'rating', 'playerNotification', 'lobby', 'puzzle'] })
    @IsDate()
    createdAt: Date;

    /**
     * When player registered an account.
     */
    @Column({ type: Date, nullable: true })
    @Expose({ groups: ['moderation'] })
    registeredAt?: null | Date;

    /**
     * For AI players, their config.
     * Should not be null for AI players: they must all have a AIConfig entry.
     */
    @OneToOne(() => AIConfig, aiConfig => aiConfig.player)
    aiConfig?: Relation<AIConfig>;

    /**
     * Link to current player overall rating.
     * If not set, consider player has not played ranked game yet,
     * and have default rating, see createInitialRating().
     */
    @OneToOne(() => Rating, { eager: true, cascade: true })
    @JoinColumn()
    @Expose({ groups: [GROUP_DEFAULT, 'lobby'] })
    @Type(() => Rating)
    currentRating?: Rating;

    @Column({ type: String, nullable: true, default: null })
    @Expose({ groups: [GROUP_DEFAULT, 'playerNotification', 'lobby', 'puzzle'] })
    avatarPath?: null | string;

    @Column({ type: String, nullable: true, default: null })
    @Expose({ groups: [GROUP_DEFAULT, 'playerNotification', 'lobby', 'puzzle'] })
    avatarThumbnailPath?: null | string;

    @Column({ type: Date, nullable: true, default: null })
    @Expose({ groups: ['moderation'] })
    avatarUpdatedAt?: null | Date;

    @Column({ type: String, nullable: true, default: null, length: 9 })
    @Expose({ groups: [GROUP_DEFAULT, 'ai_config', 'rating', 'playerNotification', 'lobby', 'puzzle', 'player_moderation_action', 'channel'] })
    pronouns: PlayerPronouns | null = null;

    @Column({ type: String, nullable: true, default: null, length: 8 })
    @Expose({ groups: [GROUP_DEFAULT, 'playerNotification', 'lobby', 'puzzle'] })
    countryFlag?: null | string;

    /**
     * Donor status, set manually from Liberapay for now.
     * Not null means player is currently donating, since this date (start of current streak).
     * When player stops donating: add the streak months to alreadyDonatedMonths, then set this back to null.
     * Sent as null to others when player hides it (showDonorSince).
     */
    @Column({ type: Date, nullable: true, default: null })
    @Expose({ groups: donorGroups })
    @Type(() => Date)
    @Transform(({ value, obj, options }) => isDonorInfoHidden(obj as Player, options.groups) ? null : value as Date | null, { toPlainOnly: true })
    isDonorSince?: null | Date;

    /**
     * Total months of previous donor periods, excluding current streak.
     * Greater than 0 with isDonorSince null means player donated in the past.
     * Sent as 0 to others when player hides it (showDonorSince).
     */
    @Column({ type: 'int', unsigned: true, default: 0 })
    @Expose({ groups: donorGroups })
    @Transform(({ value, obj, options }) => isDonorInfoHidden(obj as Player, options.groups) ? 0 : value as number, { toPlainOnly: true })
    alreadyDonatedMonths?: number;

    /**
     * Popover theme chosen by a donor.
     * Kept when player stops donating, but hidden until they donate again.
     */
    @Column({ type: String, nullable: true, default: null, length: 24 })
    @Expose({ groups: donorGroups })
    @Transform(({ value, obj }: { value: PlayerThemeId | null, obj: Player }) => obj.isDonorSince ? value : null, { toPlainOnly: true })
    playerTheme?: null | PlayerThemeId;

    /**
     * Donor chose to display isDonorSince and alreadyDonatedMonths (popover, profile).
     * Null means not set yet, defaults to true.
     */
    @Column({ type: Boolean, nullable: true, default: null })
    @Expose({ groups: donorGroups })
    showDonorSince?: null | boolean;
}
