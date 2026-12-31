# PURPOSE: Test file that checks test dockerfile for honeycomb-mcp-server.
"""Hold the container build to the multi-stage-dockerfile skill.

Loads the real Dockerfile, .dockerignore and docker-compose.yml and checks the
practices the skill documents: a builder stage and a minimal runtime stage,
pinned base images, a non-root user, a healthcheck, no secret or data copied
into the image, and a hardened compose runtime.
"""

import os
import re
import unittest

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def read(relative):
    with open(os.path.join(ROOT, relative), encoding="utf-8") as handle:
        return handle.read()


class TestMultiStageDockerfile(unittest.TestCase):
    def setUp(self):
        self.dockerfile = read("Dockerfile")
        self.ignore = read(".dockerignore")
        self.compose = read("docker-compose.yml")

    def test_two_named_stages_with_pinned_base_images(self):
        stages = re.findall(r"^FROM\s+(\S+)\s+AS\s+(\S+)\s*$", self.dockerfile, re.M)
        self.assertEqual([name for _, name in stages], ["builder", "runtime"])
        for image, _ in stages:
            self.assertRegex(image, r"^[a-z0-9./_-]+:[0-9]+\.[0-9]+(\.[0-9]+)?(-slim)?$")
            self.assertNotIn(":latest", image)
        self.assertIn("COPY --from=builder /opt/venv /opt/venv", self.dockerfile)

    def test_runtime_runs_as_non_root_with_a_healthcheck(self):
        runtime = self.dockerfile.split("AS runtime", 1)[1]
        self.assertRegex(runtime, r"USER\s+10001:10001\b")
        self.assertNotRegex(runtime, r"USER\s+root\b")
        self.assertRegex(runtime, r"HEALTHCHECK\s+--interval=\d+s")
        self.assertIn('ENTRYPOINT ["python", "honeycomb_mcp_server.py"]', runtime)

    def test_build_context_excludes_secrets_and_local_state(self):
        for pattern in (".env", "*.env", "data/", ".git/", "__pycache__/", "vault_store.db"):
            self.assertRegex(self.ignore, r"(?m)^" + re.escape(pattern) + r"$")
        self.assertNotRegex(self.dockerfile, r"(?m)^COPY\s+\.\s")
        self.assertNotRegex(self.dockerfile, r"(?m)^COPY\s+.*\.env")

    def test_explicit_copy_list_has_no_secret_paths(self):
        copies = re.findall(r"^COPY\s+(.+)$", self.dockerfile, re.M)
        self.assertGreaterEqual(len(copies), 6)
        for line in copies:
            self.assertNotIn(".env", line)
            self.assertNotIn("vault_store.db", line)

    def test_compose_hardens_the_runtime(self):
        for setting in ("read_only: true", "no-new-privileges:true", "cap_drop:",
                        "healthcheck:", "image: honeycomb-mcp-server:"):
            self.assertIn(setting, self.compose)
        self.assertIn("ALL", self.compose)


if __name__ == "__main__":
    unittest.main()
