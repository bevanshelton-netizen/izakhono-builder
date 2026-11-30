from __future__ import annotations

import asyncio
import unittest

from node01.integration import ControlPlaneExecutor
from node01.models import Task, TaskStatus
from node01.registry import REGISTRY


class IntegrationExecutorTests(unittest.TestCase):
    def test_registered_specialist_uses_deterministic_gateway_fallback(self):
        async def scenario():
            agent = REGISTRY["product.strategy"]
            task = Task("strategy-1", "Strategy", "Assess the project objective", "product.strategy")
            return await ControlPlaneExecutor().execute(agent, task, {"objective": "validate control plane"})

        result = asyncio.run(scenario())
        self.assertEqual(result.status, TaskStatus.COMPLETED)
        self.assertEqual(result.agent_id, "product.strategy")
        self.assertEqual(result.output["result"]["mode"], "deterministic")


if __name__ == "__main__":
    unittest.main()
