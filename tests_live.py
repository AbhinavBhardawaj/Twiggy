"""Run against a test deployment. Uses only fresh sandbox users."""
import asyncio
import os
import httpx
from mcp import ClientSession
from mcp.client.streamable_http import streamablehttp_client

BASE = os.environ.get("TEST_BASE", "http://127.0.0.1:8000").rstrip("/")

async def main():
    async with httpx.AsyncClient(base_url=BASE, timeout=20) as client:
        assert (await client.get("/health")).json()["dishes"] == 3000
        assert (await client.post("/mcp", json={})).status_code == 401
        profile = dict(city="Bengaluru", diet="veg", allergens=["peanut"], budget=1000)
        token = (await client.post("/api/eval/token", json=profile)).raise_for_status().json()["token"]
        await client.post("/api/demo", json=profile)
        client.cookies.clear()
        assert (await client.post("/api/profile", json={})).status_code == 401
    headers = {"Authorization": "Bearer " + token}
    async with streamablehttp_client(BASE + "/mcp", headers=headers) as (reader, writer, _):
        async with ClientSession(reader, writer) as session:
            await session.initialize()
            assert len((await session.list_tools()).tools) == 8
            async def call(name, **args):
                result = await session.call_tool(name, args)
                assert result.structuredContent, result.content
                return result.structuredContent
            assert (await call("add_to_cart", dish_id="D0010"))["code"] == "ALLERGEN_BLOCKED"
            found = await call("search_restaurants", max_price=500)
            if not found["dishes"]:
                raise RuntimeError("No open restaurants. Run during Bengaluru service hours.")
            dish = found["dishes"][0]
            await call("add_to_cart", dish_id=dish["id"])
            preview = await call("preview_order")
            order = await call("place_order", confirmation_id=preview["confirmation_id"])
            assert (await call("track_order", order_id=order["order_id"]))["total"] == dish["price"]
            assert (await call("cancel_order", order_id=order["order_id"]))["status"] == "CANCELLED"
            print("Verified MCP token, tools, policy, preview, order, status and cancellation")

if __name__ == "__main__":
    asyncio.run(main())
