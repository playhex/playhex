import assert from 'assert';
import { describe, it } from 'mocha';
import { channelRouteFromName } from '../channelUtils.js';

describe('channelUtils', () => {
    describe('channelRouteFromName', () => {
        it('guesses route of page displaying a channel', () => {
            assert.deepStrictEqual(channelRouteFromName('lobby-fr'), { name: 'home' });
            assert.deepStrictEqual(channelRouteFromName('tournament-my-cup'), { name: 'tournament', params: { slug: 'my-cup' } });
            assert.deepStrictEqual(channelRouteFromName('kotl-main'), { name: 'ladder', params: { slug: 'main' } });
            assert.deepStrictEqual(channelRouteFromName('hexplorer-live-abc'), { name: 'hexplorer-live', params: { publicId: 'abc' } });
            assert.deepStrictEqual(channelRouteFromName('cijm-paris-2026'), { name: 'cijm2026' });
        });

        it('returns null for unknown channels', () => {
            assert.strictEqual(channelRouteFromName('unknown'), null);
            assert.strictEqual(channelRouteFromName('lobby-xyz'), null);
        });
    });
});
