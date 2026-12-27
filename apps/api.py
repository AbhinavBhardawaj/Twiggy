"""Public FastAPI backend. The internal commerce worker binds only to loopback."""
import asyncio
import json
import os
from contextlib import asynccontextmanager
from typing import Literal

import httpx
from fastapi import FastAPI, HTTPException, Request
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field


@asynccontextmanager
async def lifespan(app):
    env = dict(os.environ, HOST="127.0.0.1", PORT="8317")
    worker = await asyncio.create_subprocess_exec("node", "apps/server/index.js", env=env)
    try:
        async with httpx.AsyncClient(base_url="http://127.0.0.1:8317", timeout=45, trust_env=False) as client:
            app.state.client = client
            for _ in range(150):
                if worker.returncode is not None:
                    raise RuntimeError("Commerce worker stopped during startup")
                try:
                    if (await client.get("/health")).is_success:
                        break
                except httpx.ConnectError:
                    pass
                await asyncio.sleep(.2)
            else:
                raise RuntimeError("Commerce worker unavailable")
            yield
    finally:
        if worker.returncode is None:
            worker.terminate()
            await worker.wait()

app = FastAPI(title="Twiggy Genie", lifespan=lifespan, docs_url=None, redoc_url=None)

class Profile(BaseModel):
    city: Literal["Bengaluru", "Mumbai", "Delhi", "Hyderabad", "Chennai", "Pune"]
    diet: Literal["veg", "eggetarian", "nonveg", "jain"]
    allergens: list[str] = Field(default_factory=list, max_length=32)
    budget: int = Field(default=500, gt=0, le=1000000, strict=True)
    address: str | None = None
    coords: tuple[float, float] | None = None

def headers(req):
    # Railway sets X-Real-IP. The worker accepts this name from loopback only.
    client_ip = req.headers.get("x-real-ip") or (req.client.host if req.client else "unknown")
    return {"x-twiggy-client": client_ip[:64]} | {k: v for k, v in req.headers.items() if k in
            {"host", "content-type", "cookie", "authorization", "origin", "accept", "mcp-protocol-version"}}

async def forward(req, body=None):
    if body is None:
        buf = bytearray()
        async for chunk in req.stream():
            if len(buf) + len(chunk) > 65536:
                raise HTTPException(413)
            buf.extend(chunk)
        body = bytes(buf)
    client = app.state.client
    upstream = client.build_request(req.method, req.url.path, headers=headers(req), content=body)
    # Never forward another browser's session from the shared HTTP connection pool.
    upstream.headers["cookie"] = req.headers.get("cookie", "")
    res = await client.send(upstream, stream=True)
    out = {k: v for k, v in res.headers.items() if k in {
        "set-cookie", "content-type", "www-authenticate", "cache-control", "allow",
        "content-security-policy", "x-content-type-options"}}
    async def chunks():
        try:
            async for part in res.aiter_bytes():
                yield part
        finally:
            await res.aclose()
    return StreamingResponse(chunks(), status_code=res.status_code, headers=out)

@app.post("/api/eval/token")
async def sandbox(profile: Profile, request: Request):
    return await forward(request, profile.model_dump_json(exclude_none=True).encode())

@app.get("/api/orders/{order_id}/events")
async def events(order_id: str, request: Request):
    async def stream():
        while not await request.is_disconnected():
            res = await app.state.client.post("/api/tools/track_order", json={"order_id": order_id},
                headers={"cookie": request.headers.get("cookie", ""), "authorization": request.headers.get("authorization", "")})
            data = res.json()
            yield "data: " + json.dumps(data) + "\n\n"
            if not res.is_success or data.get("code") or data.get("status") in ("DELIVERED", "CANCELLED"):
                break
            await asyncio.sleep(3)
    return StreamingResponse(stream(), media_type="text/event-stream", headers={"Cache-Control":"no-store"})

@app.api_route("/mcp", methods=["GET", "POST", "DELETE"])
async def mcp(request: Request):
    return await forward(request)

@app.api_route("/{route:path}", methods=["GET", "POST"])
async def commerce(route: str, request: Request):
    if route not in {"", "app.js", "art.js", "lab", "lab.js", "group.js", "style.css", "health", "api/chat", "api/profile", "api/login",
                     "api/group", "api/demo", "api/signup", "api/logout", "api/token", "api/revoke"} and not route.startswith("api/tools/"):
        raise HTTPException(404)
    return await forward(request)

