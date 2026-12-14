# MCP server

Lets players search PlayHex games archives from their AI agent
(Claude Code, claude.ai, Cursor...), e.g "find games of player X lost on time", "list my games I lost in less than 20 moves".

Code: `src/server/mcp/`. Endpoint: `BASE_URL/mcp` (Streamable HTTP, stateless, read only).
Example requests: `http/mcp/`.

## Install

Claude Code:

``` bash
claude mcp add --transport http --client-id playhex-mcp playhex https://playhex.org/mcp
```

Then `/mcp`, select `playhex`, authenticate: a browser opens on PlayHex to authorize the application.

claude.ai: Settings > Connectors > Add custom connector, url `https://playhex.org/mcp`,
advanced settings: OAuth Client ID `playhex-mcp`, no secret.

Other agents: same url and client id. Their redirect uri must be added to the `playhex-mcp` application (see below).

## Tools

| Tool | |
|---|---|
| `whoami` | Connected player |
| `find_player` | Find players by pseudo |
| `search_games` | Ended or canceled games: player, opponent, outcome (`path`, `resign`, `time`, `forfeit`), moves count, board size, game type, dates. Paginated, 50 max per page. |
| `get_game` | One ended or canceled game by public id: moves, move timestamps, public chat |

Players are referenced by `me`, pseudo, slug or public id.
Built on `GameRepository.search()`, so no won/lost filter: when searching games of a player,
each game has `playerResult` (`won` or `lost`), the agent filters and fetches next pages.
Only ended or canceled games can be found, not games in progress.
Moves count includes swap. Tool calls are rate limited by player (60 per minute).

## Authentication

OAuth, with the [OAuth provider](oauth.md) of PlayHex, following MCP authorization spec:

- `POST /mcp` without valid token returns `401` with
  `WWW-Authenticate: Bearer resource_metadata="BASE_URL/.well-known/oauth-protected-resource/mcp"`
- Protected resource metadata (RFC 9728) at `/.well-known/oauth-protected-resource/mcp`, pointing to issuer `BASE_URL/oidc`
- Authorization server metadata also served at `/.well-known/oauth-authorization-server/oidc`
  and `/.well-known/openid-configuration/oidc`, where MCP clients look first
- `/mcp` requires an access token with `read` scope. Resource indicators (RFC 8707) are disabled:
  `resource` sent by MCP clients is ignored, tokens are regular api tokens (also valid on `/api`).
- Refresh token: oidc-provider drops `offline_access` because MCP clients do not send `prompt=consent`,
  so native clients get a refresh token anyway (see `issueRefreshToken` in `provider.ts`).
- Requests with an `Origin` header other than `BASE_URL` are rejected (DNS rebinding protection required by MCP spec).

Players see the application in "Connected applications" and can revoke it.

## `playhex-mcp` application

Public client (PKCE, no secret). Loopback redirect uris make it a native application
(only if all its `http` redirect uris are loopback ones):
any port is accepted (RFC 8252), e.g `http://localhost:54321/callback` from Claude Code.

``` bash
pnpm hex oauth:create-client \
    --client-id playhex-mcp \
    --public \
    --name "PlayHex MCP" \
    --author PlayHex \
    --logo https://playhex.org/images/logo.png \
    --description "Search your games archives from your AI agent" \
    --scope "openid offline_access read" \
    --redirect-uri http://localhost/callback \
    --redirect-uri http://127.0.0.1/callback \
    --redirect-uri https://claude.ai/api/mcp/auth_callback
```

To support another agent, add its redirect uri to `oauth_client.redirectUris` of `playhex-mcp`.

## Test locally

``` bash
npx @modelcontextprotocol/inspector
# Transport: Streamable HTTP, url http://localhost:3000/mcp, client id playhex-mcp

claude mcp add --transport http --client-id playhex-mcp playhex-local http://localhost:3000/mcp
```
