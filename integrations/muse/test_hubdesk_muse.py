"""Unit tests for the pure mutation helpers (no network, no credentials)."""

import unittest

import hubdesk_muse as hm

PROJECT = {"id": "project:demo", "slug": "demo", "name": "Demo", "description": "演示"}


class MutationTests(unittest.TestCase):
    def test_log_appends_without_touching_existing(self):
        existing = {"id": "a", "projectId": "project:demo", "kind": "log",
                    "title": "进展", "content": "旧记录", "source": "codex",
                    "tags": [], "createdAt": 1, "updatedAt": 1}
        nxt, doc = hm.apply_log({"version": 1, "items": [existing]}, PROJECT,
                                "新记录", "muse-main", ts=2)
        self.assertEqual(len(nxt["items"]), 2)
        self.assertEqual(nxt["items"][0], existing)
        self.assertEqual(doc["source"], "muse-main")
        self.assertEqual(doc["kind"], "log")

    def test_update_singleton_replaces_in_place(self):
        existing = {"id": "project:demo:status", "projectId": "project:demo",
                    "kind": "status", "title": "进度", "content": "旧",
                    "source": "", "tags": [], "createdAt": 1, "updatedAt": 5}
        nxt, doc = hm.apply_update({"version": 1, "items": [existing]}, PROJECT,
                                   "status", "新进度", "muse-alt", ts=3)
        self.assertEqual(len(nxt["items"]), 1)
        self.assertEqual(doc["content"], "新进度")
        self.assertEqual(doc["updatedAt"], 5)  # never moves backwards
        self.assertEqual(doc["source"], "muse-alt")

    def test_update_creates_missing_singleton_and_note(self):
        nxt, _ = hm.apply_update({"version": 1, "items": []}, PROJECT,
                                 "readme", "# 概览", "muse-main", ts=1)
        self.assertEqual(nxt["items"][0]["id"], "project:demo:readme")
        nxt, note = hm.apply_update(nxt, PROJECT, "note", "资料正文",
                                    "muse-main", title="设计", tags="架构,部署", ts=2)
        self.assertEqual(note["tags"], ["架构", "部署"])
        self.assertEqual(len(nxt["items"]), 2)

    def test_context_includes_singletons_and_recent_logs(self):
        docs = [
            {"id": "project:demo:readme", "projectId": "project:demo", "kind": "readme",
             "title": "概览", "content": "目标是互通", "source": "", "tags": [],
             "createdAt": 1, "updatedAt": 1},
            {"id": "l1", "projectId": "project:demo", "kind": "log", "title": "进展",
             "content": "完成接入", "source": "muse-main", "tags": [],
             "createdAt": 1700000000000, "updatedAt": 1700000000000},
            {"id": "x", "projectId": "project:other", "kind": "log", "title": "进展",
             "content": "别人的记录", "source": "", "tags": [],
             "createdAt": 2, "updatedAt": 2},
        ]
        text = hm.build_context(PROJECT, docs)
        self.assertIn("目标是互通", text)
        self.assertIn("完成接入", text)
        self.assertIn("muse-main", text)
        self.assertNotIn("别人的记录", text)

    def test_serialize_sorts_by_id_and_keeps_version(self):
        out = hm.serialize_json_file({"version": 9, "items": [{"id": "b"}, {"id": "a"}]})
        self.assertLess(out.index('"a"'), out.index('"b"'))
        self.assertIn('"version": 1', out)


if __name__ == "__main__":
    unittest.main()
