import Player from '../../shared/app/models/Player.js';

export const defaultAvatarPath = '/images/default-avatar.svg';

// Indexed by first hex char of publicId
const pastelColors = [
    '#f4a6a6', '#f7b9a1', '#f7c59f', '#f6d59f',
    '#f6e3a1', '#e2eba3', '#cde8a5', '#b6e3ae',
    '#a8e0b8', '#a3dcd6', '#a4d8ea', '#a6d4f2',
    '#b4c0f0', '#c2b8f0', '#cdb4f0', '#ecb4e0',
];

const escapeXml = (s: string): string => s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');

/**
 * Square svg with first letter of pseudo on a pastel background depending on publicId.
 */
const letterAvatar = (player: Pick<Player, 'publicId' | 'pseudo'>): string => {
    const letter = escapeXml(([...player.pseudo][0] ?? '?').toUpperCase());
    const color = pastelColors[parseInt(player.publicId[0], 16)] ?? pastelColors[0];
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256"><rect width="256" height="256" fill="${color}"/><text x="128" y="128" dy="0.35em" text-anchor="middle" font-family="system-ui, sans-serif" font-size="128" font-weight="600" fill="#343a40">${letter}</text></svg>`;

    return `data:image/svg+xml,${encodeURIComponent(svg)}`;
};

/**
 * Player avatar, or a generated one if none. Guests get the generic default avatar.
 */
export const playerAvatarSrc = (player: Player | null | undefined, thumbnail = false): string => {
    if (!player) {
        return defaultAvatarPath;
    }

    const uploaded = thumbnail
        ? player.avatarThumbnailPath ?? player.avatarPath
        : player.avatarPath;

    if (uploaded) {
        return uploaded;
    }

    if (player.isGuest || !player.pseudo) {
        return defaultAvatarPath;
    }

    return letterAvatar(player);
};
