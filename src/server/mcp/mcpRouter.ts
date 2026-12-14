import express, { type Request, type Response, Router } from 'express';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { getBearerToken, resolveOAuthAccess } from '../oauth/oauthAccess.js';
import { canRead } from '../oauth/oauthApiPolicy.js';
import { getOidcProvider, OIDC_PATH_PREFIX } from '../oauth/provider.js';
import { createMcpServer } from './createMcpServer.js';
import { getMcpResourceMetadataUrl, getMcpResourceUrl, MCP_PATH, MCP_SCOPE } from './mcpResource.js';
import logger from '../services/logger.js';
import { getBaseUrl } from '../services/baseUrl.js';

const getIssuer = (): string => getBaseUrl() + OIDC_PATH_PREFIX;

/**
 * Scopes MCP clients should request.
 * oidc-provider drops offline_access without prompt=consent, native clients get a refresh token anyway, see issueRefreshToken.
 */
const REQUESTED_SCOPES = `${MCP_SCOPE} offline_access`;

const setWwwAuthenticate = (res: Response, error?: 'invalid_token' | 'insufficient_scope'): void => {
    const params = [
        `resource_metadata="${getMcpResourceMetadataUrl()}"`,
        `scope="${REQUESTED_SCOPES}"`,
    ];

    if (error) {
        params.unshift(`error="${error}"`);
    }

    res.set('WWW-Authenticate', `Bearer ${params.join(', ')}`);
};

const sendUnauthorized = (res: Response, error?: 'invalid_token'): void => {
    setWwwAuthenticate(res, error);
    res.status(401).send({ error: error ?? 'unauthorized' });
};

/**
 * Prevents DNS rebinding, required by MCP spec. Agents do not send Origin, browsers on another site do.
 */
const isAllowedOrigin = (origin: undefined | string): boolean => origin === undefined || origin === new URL(getBaseUrl()).origin;

const jsonRpcError = (res: Response, status: number, message: string): void => {
    res.status(status).send({ jsonrpc: '2.0', error: { code: -32000, message }, id: null });
};

/**
 * MCP server to search games archives from an agent, see docs/mcp.md.
 * Stateless Streamable HTTP, authenticated with an OAuth access token with "read" scope.
 */
export const mcpRouter = (): Router => {
    const router = Router();

    // Protected Resource Metadata (RFC 9728): tells MCP clients where to authenticate
    const protectedResourceMetadata = (_req: Request, res: Response): void => {
        res.set('Access-Control-Allow-Origin', '*');
        res.send({
            resource: getMcpResourceUrl(),
            authorization_servers: [getIssuer()],
            scopes_supported: REQUESTED_SCOPES.split(' '),
            bearer_methods_supported: ['header'],
            resource_name: 'PlayHex',
        });
    };

    router.get(`/.well-known/oauth-protected-resource${MCP_PATH}`, protectedResourceMetadata);
    router.get('/.well-known/oauth-protected-resource', protectedResourceMetadata);

    // Authorization server metadata at the urls MCP clients try first for an issuer with a path (RFC 8414),
    // served by oidc-provider as if requested on /oidc/.well-known/openid-configuration
    const oidcCallback = getOidcProvider().callback();

    const authorizationServerMetadata = (req: Request, res: Response): void => {
        req.url = '/.well-known/openid-configuration';
        req.originalUrl = `${OIDC_PATH_PREFIX}/.well-known/openid-configuration`;

        void oidcCallback(req, res);
    };

    router.get(`/.well-known/oauth-authorization-server${OIDC_PATH_PREFIX}`, authorizationServerMetadata);
    router.get(`/.well-known/openid-configuration${OIDC_PATH_PREFIX}`, authorizationServerMetadata);

    router.post(MCP_PATH, express.json({ limit: '1mb' }), async (req, res) => {
        if (!isAllowedOrigin(req.headers.origin)) {
            jsonRpcError(res, 403, 'Origin not allowed');
            return;
        }

        const token = getBearerToken(req.headers);

        if (token === null) {
            sendUnauthorized(res);
            return;
        }

        try {
            const oauthAccess = await resolveOAuthAccess(token);

            if (oauthAccess === null) {
                sendUnauthorized(res, 'invalid_token');
                return;
            }

            if (!canRead(oauthAccess.scopes)) {
                setWwwAuthenticate(res, 'insufficient_scope');
                res.status(403).send({ error: 'insufficient_scope' });
                return;
            }

            const server = createMcpServer(oauthAccess.player);
            const transport = new StreamableHTTPServerTransport({
                sessionIdGenerator: undefined,
                enableJsonResponse: true,
            });

            res.on('close', () => {
                void transport.close();
                void server.close();
            });

            await server.connect(transport);
            await transport.handleRequest(req, res, req.body);
        } catch (e) {
            logger.error('MCP request error', { errorMessage: (e as Error)?.message, stack: (e as Error)?.stack });

            if (!res.headersSent) {
                jsonRpcError(res, 500, 'Internal server error');
            }
        }
    });

    // Stateless: no server-initiated stream, no session to delete
    router.all(MCP_PATH, (_req, res) => {
        res.set('Allow', 'POST');
        jsonRpcError(res, 405, 'Method not allowed');
    });

    return router;
};
