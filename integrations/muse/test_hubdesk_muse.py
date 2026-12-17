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


class InboxTests(unittest.TestCase):
    def test_register_upserts_and_heartbeat(self):
        nxt, agent = hm.apply_register_agent({"version": 1, "items": []}, "muse-main",
                                             name="主 Muse", capabilities="memory,inbox", ts=10)
        self.assertEqual(agent["capabilities"], ["memory", "inbox"])
        nxt, agent = hm.apply_register_agent(nxt, "muse-main", ts=20)
        self.assertEqual(len(nxt["items"]), 1)
        self.assertEqual(agent["createdAt"], 10)
        self.assertEqual(agent["lastSeenAt"], 20)
        nxt, agent = hm.apply_heartbeat(nxt, "muse-main", ts=30)
        self.assertEqual(agent["lastSeenAt"], 30)
        with self.assertRaises(hm.UserError):
            hm.apply_heartbeat(nxt, "muse-alt", ts=30)

    def test_send_ack_done_flow(self):
        nxt, msg = hm.apply_send_message({"version": 1, "items": []}, "muse-main",
                                         "muse-alt", "task", "验收", "请确认收件箱",
                                         ts=100, msg_id="msg-1")
        self.assertEqual(msg["status"], "unread")
        with self.assertRaises(hm.UserError):
            hm.apply_ack(nxt, "msg-1", "muse-main", ts=110)  # sender cannot ack own
        nxt, msg = hm.apply_ack(nxt, "msg-1", "muse-alt", ts=120)
        self.assertEqual(msg["status"], "ack")
        nxt, msg = hm.apply_done(nxt, "msg", "muse-alt", ts=130)  # unique prefix ok
        self.assertEqual(msg["status"], "done")

    def test_claim_lease_blocks_second_agent_until_expiry(self):
        nxt, _ = hm.apply_send_message({"version": 1, "items": []}, "muse-main",
                                       "*", "task", "广播任务", "谁有空谁做",
                                       ts=0, msg_id="task-1")
        nxt, msg = hm.apply_claim(nxt, "task-1", "muse-alt", lease_minutes=60, ts=1000)
        self.assertEqual(msg["claimedBy"], "muse-alt")
        with self.assertRaises(hm.UserError):
            hm.apply_claim(nxt, "task-1", "muse-main", ts=2000)
        after_lease = 1000 + 60 * 60_000 + 1
        nxt, msg = hm.apply_claim(nxt, "task-1", "muse-main", ts=after_lease)
        self.assertEqual(msg["claimedBy"], "muse-main")

    def test_inbox_filters_recipient_unread_and_done(self):
        items = []
        file = {"version": 1, "items": items}
        file, _ = hm.apply_send_message(file, "muse-main", "muse-alt", "message",
                                        "给 alt", "hi", ts=1, msg_id="a")
        file, _ = hm.apply_send_message(file, "muse-alt", "muse-main", "message",
                                        "给 main", "hi", ts=2, msg_id="b")
        file, _ = hm.apply_send_message(file, "muse-main", "*", "message",
                                        "广播", "hi", ts=3, msg_id="c")
        file, _ = hm.apply_done(file, "c", "muse-alt", ts=4)
        inbox = hm.inbox_messages(file["items"], "muse-alt")
        self.assertEqual([m["id"] for m in inbox], ["a"])
        inbox_all = hm.inbox_messages(file["items"], "muse-alt", include_done=True)
        self.assertEqual([m["id"] for m in inbox_all], ["a", "c"])
        self.assertEqual([m["id"] for m in hm.inbox_messages(
            file["items"], "muse-main", unread_only=True)], ["b"])

    def test_send_validates_kind_recipient_and_size(self):
        empty = {"version": 1, "items": []}
        with self.assertRaises(hm.UserError):
            hm.apply_send_message(empty, "muse-main", "muse-alt", "chat", "s", "body")
        with self.assertRaises(hm.UserError):
            hm.apply_send_message(empty, "muse-main", "Bad Id", "message", "s", "body")
        with self.assertRaises(hm.UserError):
            hm.apply_send_message(empty, "muse-main", "muse-alt", "message", "s", "  ")


class ReadableViewTests(unittest.TestCase):
    TODOS = [
        {"id": "t1", "title": "低优先", "done": False, "priority": "low",
         "project": "", "createdAt": 1, "updatedAt": 1},
        {"id": "t2", "title": "高优先逾期", "done": False, "priority": "high",
         "project": "hubdesk", "dueDate": "2026-12-16", "createdAt": 2, "updatedAt": 2},
        {"id": "t3", "title": "已完成", "done": True, "priority": "high",
         "project": "", "createdAt": 3, "updatedAt": 3},
    ]
    EVENTS = [
        {"id": "e1", "title": "今天的事", "date": "2026-12-17", "startTime": "09:00",
         "endTime": "10:00", "description": "", "createdAt": 1, "updatedAt": 1},
        {"id": "e2", "title": "下周的事", "date": "2026-12-25", "description": "",
         "createdAt": 2, "updatedAt": 2},
        {"id": "e3", "title": "过去的事", "date": "2026-12-01", "description": "",
         "createdAt": 3, "updatedAt": 3},
    ]

    def test_todos_sorted_by_priority_and_done_hidden(self):
        text = hm.format_todos(self.TODOS)
        self.assertLess(text.index("高优先逾期"), text.index("低优先"))
        self.assertNotIn("已完成", text)
        self.assertIn("未完成 2 / 共 3", text)
        self.assertIn("已完成", hm.format_todos(self.TODOS, include_done=True))

    def test_events_window_and_today_view(self):
        text = hm.format_events(self.EVENTS, "2026-12-17", days=7)
        self.assertIn("今天的事", text)
        self.assertNotIn("下周的事", text)
        self.assertNotIn("过去的事", text)
        today = hm.format_today(self.TODOS, self.EVENTS, "2026-12-17")
        self.assertIn("今天的事", today)
        self.assertIn("逾期", today)
        self.assertIn("高优先逾期", today)

    def test_notes_recent_first_with_snippet(self):
        notes = [
            {"id": "n1", "title": "旧笔记", "content": "旧", "tags": [],
             "createdAt": 1, "updatedAt": 1},
            {"id": "n2", "title": "新笔记", "content": "新内容", "tags": ["ai"],
             "createdAt": 2, "updatedAt": 2},
        ]
        text = hm.format_notes(notes)
        self.assertLess(text.index("新笔记"), text.index("旧笔记"))
        self.assertIn("#ai", text)

    def test_overview_counts_and_truncation(self):
        text = hm.format_overview([PROJECT], self.TODOS, [], self.EVENTS,
                                  "2026-12-17", unread=1, max_chars=200)
        self.assertIn("收件箱未读 1", text)
        self.assertIn("截断", text)
        self.assertLessEqual(len(text), 260)

    def test_extract_norms_from_public_memory_readme(self):
        projects = [{"id": "project:public-memory", "slug": "public-memory",
                     "name": "公共记忆"}]
        docs = [{"id": "project:public-memory:readme",
                 "projectId": "project:public-memory", "kind": "readme",
                 "title": "概览", "content": "# 规范 v1", "source": "muse-main",
                 "tags": [], "createdAt": 1, "updatedAt": 1}]
        self.assertIn("规范 v1", hm.extract_norms(projects, docs))
        with self.assertRaises(hm.UserError):
            hm.extract_norms([], docs)


class EphemeralCryptoTest(unittest.TestCase):
    def test_aes_gcm_matches_node_vector(self):
        # Node crypto aes-256-gcm 向量：key=0x07*32, iv=0x03*12
        import base64
        ct, tag = hm.aes_gcm_encrypt(bytes([7]) * 32, bytes([3]) * 12,
                                     "hello 验证码 123456".encode())
        self.assertEqual(base64.b64encode(ct).decode(), "TZvPbzUIt+j2qOzdDPd+LNwO09uBow==")
        self.assertEqual(base64.b64encode(tag).decode(), "C4NHFVBY4TKulgG6iCNlNQ==")
        self.assertEqual(hm.aes_gcm_decrypt(bytes([7]) * 32, bytes([3]) * 12, ct, tag).decode(),
                         "hello 验证码 123456")

    def test_aes_gcm_wrong_key_rejected(self):
        ct, tag = hm.aes_gcm_encrypt(bytes(32), bytes(12), b"secret")
        with self.assertRaises(ValueError):
            hm.aes_gcm_decrypt(bytes([1]) * 32, bytes(12), ct, tag)

    def test_purge_expired(self):
        items = [{"id": "a", "expiresAt": 100}, {"id": "b", "expiresAt": 200}]
        self.assertEqual([i["id"] for i in hm._purge_expired(items, 150)], ["b"])


if __name__ == "__main__":
    unittest.main()
