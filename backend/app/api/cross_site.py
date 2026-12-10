"""Refuse writes a browser sends from another site, sign-in included (CSRF).

The session cookie is SameSite=Lax already. Browsers also say where a request comes from in
Sec-Fetch-Site; tools that send no such header (smoke tests, k6) are not affected.
"""

from __future__ import annotations

from starlette.responses import JSONResponse
from starlette.types import ASGIApp, Receive, Scope, Send

UNSAFE_METHODS = frozenset({"POST", "PUT", "PATCH", "DELETE"})
# same-site would let a sibling subdomain (grafana.<domain>) write to the API.
REFUSED_SITES = frozenset({b"cross-site", b"same-site"})


class CrossSiteWriteGuard:
    def __init__(self, app: ASGIApp) -> None:
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] == "http" and scope["method"] in UNSAFE_METHODS:
            for name, value in scope["headers"]:
                if name == b"sec-fetch-site" and value.lower() in REFUSED_SITES:
                    response = JSONResponse(
                        status_code=403,
                        content={
                            "detail": "Requests from another site cannot change data",
                            "code": "cross_site_request",
                        },
                    )
                    await response(scope, receive, send)
                    return
        await self.app(scope, receive, send)
