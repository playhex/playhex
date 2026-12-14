import assert from 'assert';
import { describe, it } from 'mocha';
import { oauthClientToMetadata } from '../../oauth/TypeOrmOidcAdapter.js';
import { OAuthClient } from '../../../shared/app/models/index.js';

const createClient = (clientSecret: null | string, redirectUris: string[]): OAuthClient => {
    const client = new OAuthClient();

    client.clientId = 'test';
    client.clientSecret = clientSecret;
    client.name = 'Test';
    client.author = 'Test';
    client.logoUri = 'https://example.com/logo.png';
    client.websiteUri = null;
    client.redirectUris = redirectUris;
    client.grantTypes = ['authorization_code', 'refresh_token'];
    client.allowedScopes = 'openid read';

    return client;
};

describe('oauthClientToMetadata', () => {
    it('makes public clients with a loopback redirect uri native, so any port is accepted', () => {
        assert.strictEqual(oauthClientToMetadata(createClient(null, ['http://localhost/callback'])).application_type, 'native');
        assert.strictEqual(oauthClientToMetadata(createClient(null, ['http://127.0.0.1/callback', 'https://claude.ai/api/mcp/auth_callback'])).application_type, 'native');
    });

    it('keeps web application type otherwise', () => {
        assert.strictEqual(oauthClientToMetadata(createClient(null, ['https://example.com/callback'])).application_type, 'web');
        assert.strictEqual(oauthClientToMetadata(createClient('secret', ['http://localhost/callback'])).application_type, 'web');
        assert.strictEqual(oauthClientToMetadata(createClient(null, ['https://localhost/callback'])).application_type, 'web');
        assert.strictEqual(oauthClientToMetadata(createClient(null, ['http://localhost/callback', 'http://192.168.1.10:5173/callback'])).application_type, 'web');
    });
});
