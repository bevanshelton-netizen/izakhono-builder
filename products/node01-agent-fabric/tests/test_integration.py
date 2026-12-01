from __future__ import annotations

import asyncio
import unittest

from node01.integration import ControlPlaneExecutor
from node01.models import Task, TaskStatus
from node01.registry import REGISTRY


class IntegrationExecutorTests(unittest.TestCase):
    def test_supported_ai_gateway_capability_uses_deterministic_adapter(self):
        async def scenario():
            agent = REGISTRY["ai.gateway"]
            task = Task("gateway-1", "AI Gateway", "Classify the objective", "ai.gateway")
            return await ControlPlaneExecutor().execute(agent, task, {"objective": "validate control plane"})

        result = asyncio.run(scenario())
        self.assertEqual(result.status, TaskStatus.COMPLETED)
        self.assertEqual(result.agent_id, "ai.gateway")
        self.assertEqual(result.output["kind"], "ai.complete")
        self.assertEqual(result.output["result"]["mode"], "deterministic")

    def test_unmapped_registered_capability_fails_closed(self):
        async def scenario():
            agent = REGISTRY["product.strategy"]
            task = Task("strategy-1", "Strategy", "Assess the project objective", "product.strategy")
            return await ControlPlaneExecutor().execute(agent, task, {"objective": "validate control plane"})

        result = asyncio.run(scenario())
        self.assertEqual(result.status, TaskStatus.FAILED)
        self.assertEqual(result.agent_id, "product.strategy")
        self.assertEqual(result.error, "no control-plane route for product.strategy")


if __name__ == "__main__":
    unittest.main()
