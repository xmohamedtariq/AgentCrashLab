"""Local tool-call paths. Optional SDKs are imported only when selected."""

import asyncio
import json
from typing import TypedDict

from .lab import Trial

ADAPTERS = ("python", "fastmcp", "langgraph", "agents")


class Action(TypedDict, total=False):
    key: str
    payload: str
    receipt: str


def adapter(name: str, trial: Trial):
    def write(key: str, payload: str) -> str:
        """Commit a single synthetic operation and return its receipt."""
        return trial.write(key, payload)

    if name == "python":
        return write
    if name == "fastmcp":
        from fastmcp import Client, FastMCP

        server = FastMCP("AgentCrashLab")
        server.tool(write)

        async def invoke(key, payload):
            async with Client(server) as client:
                result = await client.call_tool("write", {"key": key, "payload": payload})
                return result.content[0].text

        return lambda key, payload: asyncio.run(invoke(key, payload))
    if name == "langgraph":
        from langgraph.graph import END, START, StateGraph

        def node(state: Action):
            return {"receipt": write(state["key"], state["payload"])}

        builder = StateGraph(Action)
        builder.add_node("write", node)
        builder.add_edge(START, "write")
        builder.add_edge("write", END)
        graph = builder.compile()
        return lambda key, payload: graph.invoke({"key": key, "payload": payload})["receipt"]
    if name == "agents":
        from agents import function_tool
        from agents.tool_context import ToolContext

        tool = function_tool(write, failure_error_function=None)

        def run(key, payload):
            args = json.dumps({"key": key, "payload": payload})
            return asyncio.run(
                tool.on_invoke_tool(
                    ToolContext(
                        context=None, tool_name="write", tool_call_id="local-1", tool_arguments=args
                    ),
                    args,
                )
            )

        return run
    raise ValueError(f"Unknown adapter {name}")
