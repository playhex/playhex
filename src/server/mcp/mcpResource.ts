import { getBaseUrl } from '../services/baseUrl.js';

export const MCP_PATH = '/mcp';

/**
 * MCP server url, advertised in protected resource metadata.
 */
export const getMcpResourceUrl = (): string => getBaseUrl() + MCP_PATH;

export const getMcpResourceMetadataUrl = (): string => `${getBaseUrl()}/.well-known/oauth-protected-resource${MCP_PATH}`;

/**
 * Scopes an MCP access token can have, MCP tools are read only.
 */
export const MCP_SCOPE = 'read';
