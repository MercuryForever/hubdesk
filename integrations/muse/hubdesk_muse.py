#!/usr/bin/env python3
"""Hubdesk shared-memory helper for Muse accounts.

Reads/writes the same private GitHub data repository as the Hubdesk web app
and CLI (data/projects.json + data/projectDocs.json), so two Muse accounts
(and local agents) share one project-memory blackboard.

Auth: a fine-grained GitHub PAT scoped to the data repository only, stored
through Muse's secure custom-connector flow. This helper never sees the raw
token; it attaches the credential surrogate and Muse swaps in the real
token on the approved request to api.github.com. Never paste the PAT into
chat, files, or environment variables.

Config (non-secret) comes from environment variables or
~/.hubdesk-muse/config.json:
  HUBDESK_OWNER / HUBDESK_REPO / HUBDESK_BRANCH
  HUBDESK_AGENT_ID        stable id of this agent, e.g. muse-main
  HUBDESK_CREDENTIAL      custom connector name, default custom.hubdesk-data
"""

from __future__ import annotations

import argparse
import base64
import json
import os
import re
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
import uuid
from datetime import datetime
from pathlib import Path
from zoneinfo import ZoneInfo

sys.path.insert(0, "/opt/muse/skills/custom-connector-setup/bin")

PROJECTS_PATH = "data/projects.json"
DOCS_PATH = "data/projectDocs.json"
AGENTS_PATH = "data/agents.json"
MESSAGES_PATH = "data/messages.json"
COLLECTION_PATHS = {
    "todos": "data/todos.json",
    "notes": "data/notes.json",
    "bookmarks": "data/bookmarks.json",
    "events": "data/events.json",
    "assets": "data/assets.json",
}
PRIORITY_ORDER = {"high": 0, "medium": 1, "low": 2, "none": 3}
PRIORITY_LABELS = {"high": "高", "medium": "中", "low": "低", "none": ""}
DEFAULT_TIMEZONE = "Asia/Shanghai"
MESSAGE_KINDS = ("message", "question", "task", "handoff")
MESSAGE_STATUSES = ("unread", "ack", "done")
MAX_MESSAGE_BYTES = 64 * 1024
SINGLETON_KINDS = ("readme", "plan", "status")
DOC_KINDS = SINGLETON_KINDS + ("log", "note")
DOC_LABELS = {"readme": "概览", "plan": "计划", "status": "进度", "log": "进展", "note": "资料"}
SLUG_RE = re.compile(r"^[a-z0-9][a-z0-9_-]*$")
API_HOST = "api.github.com"
MAX_CONTENT_BYTES = 2 * 1024 * 1024


class UserError(Exception):
    pass


def config_path() -> Path:
    return Path(os.environ.get("HUBDESK_CONFIG") or Path.home() / ".hubdesk-muse" / "config.json")


def load_config() -> dict:
    file_cfg: dict = {}
    try:
        file_cfg = json.loads(config_path().read_text(encoding="utf-8"))
    except Exception:
        file_cfg = {}
    cfg = {
        "owner": os.environ.get("HUBDESK_OWNER") or file_cfg.get("owner") or "",
        "repo": os.environ.get("HUBDESK_REPO") or file_cfg.get("repo") or "workbench-data",
        "branch": os.environ.get("HUBDESK_BRANCH") or file_cfg.get("branch") or "main",
        "agent_id": os.environ.get("HUBDESK_AGENT_ID") or file_cfg.get("agent_id") or "",
        "credential": os.environ.get("HUBDESK_CREDENTIAL") or file_cfg.get("credential") or "custom.hubdesk-data",
        "timezone": os.environ.get("HUBDESK_TIMEZONE") or file_cfg.get("timezone") or "",
    }
    if not cfg["owner"]:
        raise UserError("缺少数据仓库所有者：设置 HUBDESK_OWNER 或运行 config set owner <owner>")
    return cfg


def save_config(values: dict) -> dict:
    path = config_path()
    current: dict = {}
    try:
        current = json.loads(path.read_text(encoding="utf-8"))
    except Exception:
        current = {}
    for key in ("owner", "repo", "branch", "agent_id", "credential", "timezone"):
        if values.get(key) is not None:
            current[key] = values[key]
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(current, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    os.chmod(path, 0o600)
    return current


def now_ms() -> int:
    return int(time.time() * 1000)


def parse_tags(raw) -> list[str]:
    if isinstance(raw, list):
        items = raw
    elif raw:
        items = re.split(r"[,，]", str(raw))
    else:
        items = []
    seen: list[str] = []
    for item in items:
        tag = str(item).strip().lstrip("#")
        if tag and tag not in seen:
            seen.append(tag)
    return seen


def serialize_json_file(data: dict) -> str:
    items = sorted(data.get("items") or [], key=lambda x: str(x.get("id")))
    return json.dumps({**data, "version": 1, "items": items}, ensure_ascii=False, indent=2) + "\n"


class _NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args):
        raise UserError("GitHub API 返回了重定向，已拒绝跟随")


class GitHubStore:
    """Minimal GitHub Contents API client mirroring cli/core.mjs semantics."""

    def __init__(self, cfg: dict):
        self.cfg = cfg
        self.repo_base = (
            f"https://{API_HOST}/repos/{urllib.parse.quote(cfg['owner'], safe='')}"
            f"/{urllib.parse.quote(cfg['repo'], safe='')}"
        )

    def request(self, method: str, path: str, body: dict | None = None):
        from dynamic_credentials import add_surrogate_to_request, read_json_response

        url = self.repo_base + path
        data = json.dumps(body).encode("utf-8") if body is not None else None
        req = urllib.request.Request(url, data=data, method=method)
        req.add_header("Accept", "application/vnd.github+json")
        req.add_header("X-GitHub-Api-Version", "2022-11-28")
        if data is not None:
            req.add_header("Content-Type", "application/json")
        add_surrogate_to_request(req, self.cfg["credential"], allowed_hosts=[API_HOST])
        try:
            with urllib.request.build_opener(_NoRedirect()).open(req, timeout=30) as resp:
                return read_json_response(resp)
        except urllib.error.HTTPError as exc:
            try:
                payload = json.loads(exc.read().decode("utf-8", "replace"))
                message = str(payload.get("message") or "")
            except Exception:
                message = ""
            err = UserError(self._friendly(exc.code, message))
            err.status = exc.code  # type: ignore[attr-defined]
            err.api_message = message  # type: ignore[attr-defined]
            raise err from exc
        except urllib.error.URLError as exc:
            raise UserError(f"无法连接 GitHub API：{exc.reason}") from exc

    @staticmethod
    def _friendly(status: int, message: str) -> str:
        if status == 401:
            return "GitHub 令牌无效或已过期"
        if status == 403:
            return "GitHub API 请求过于频繁，请稍后再试" if "rate limit" in message.lower() else "令牌权限不足：请为数据仓库授予 Contents 读写权限"
        if status == 404:
            return "找不到数据仓库或分支：请检查仓库名、分支和令牌授权范围"
        return f"GitHub API 错误（{status}）：{message or '未知错误'}"

    def read_file(self, rel_path: str):
        encoded = "/".join(urllib.parse.quote(part, safe="") for part in rel_path.split("/"))
        branch = urllib.parse.quote(self.cfg["branch"], safe="")
        try:
            data = self.request("GET", f"/contents/{encoded}?ref={branch}")
        except UserError as err:
            if getattr(err, "status", None) == 404:
                return None, None
            raise
        if not isinstance(data, dict) or not isinstance(data.get("content"), str):
            raise UserError(f"{rel_path} 不是可读取的文件")
        content = base64.b64decode(re.sub(r"\s", "", data["content"])).decode("utf-8")
        return content, data.get("sha")

    def write_file(self, rel_path: str, content: str, message: str, sha):
        encoded = "/".join(urllib.parse.quote(part, safe="") for part in rel_path.split("/"))
        body = {
            "message": message,
            "content": base64.b64encode(content.encode("utf-8")).decode("ascii"),
            "branch": self.cfg["branch"],
        }
        if sha:
            body["sha"] = sha
        return self.request("PUT", f"/contents/{encoded}", body)

    def read_json(self, rel_path: str):
        content, sha = self.read_file(rel_path)
        if content is None:
            return {"version": 1, "items": []}, None
        try:
            data = json.loads(content)
        except json.JSONDecodeError as exc:
            raise UserError(f"远程文件 {rel_path} 不是有效的 JSON") from exc
        if not isinstance(data, dict) or not isinstance(data.get("items"), list):
            raise UserError(f"远程文件 {rel_path} 格式无效（缺少 items 数组）")
        return data, sha

    def update_json(self, rel_path: str, mutate, message: str) -> bool:
        last_error = None
        for attempt in range(1, 5):
            data, sha = self.read_json(rel_path)
            nxt = mutate(data)
            if nxt is None:
                return False
            try:
                self.write_file(rel_path, serialize_json_file(nxt), message, sha)
                return True
            except UserError as err:
                status = getattr(err, "status", None)
                api_message = getattr(err, "api_message", "") or ""
                conflict = status == 409 or (status == 422 and re.search(r"sha|branch|reference", api_message, re.I))
                if not conflict:
                    raise
                last_error = err
                time.sleep(0.15 * attempt)
        raise UserError(f"写入 {rel_path} 冲突，重试多次仍未成功：{last_error}")


# --- pure mutation helpers (unit-tested) ---

def find_project(projects: list, slug: str):
    normalized = str(slug or "").strip().lower()
    for project in projects:
        if project.get("slug") == normalized or project.get("id") == slug:
            return project
    return None


def apply_log(docs_file: dict, project: dict, content: str, source: str, title: str = "", ts: int | None = None):
    ts = ts or now_ms()
    doc = {
        "id": str(uuid.uuid4()),
        "projectId": project["id"],
        "kind": "log",
        "title": title.strip() or DOC_LABELS["log"],
        "content": content,
        "source": source.strip(),
        "tags": [],
        "createdAt": ts,
        "updatedAt": ts,
    }
    return {**docs_file, "items": [*docs_file["items"], doc]}, doc


def apply_update(docs_file: dict, project: dict, kind: str, content: str,
                 source: str, title: str | None = None, tags=None, note_id: str | None = None,
                 ts: int | None = None):
    if kind not in SINGLETON_KINDS and kind != "note":
        raise UserError("文档类型必须是 readme / plan / status / note（进展记录请使用 log）")
    ts = ts or now_ms()
    items = [dict(d) for d in docs_file["items"]]
    if kind == "note" and not note_id:
        doc = {
            "id": str(uuid.uuid4()), "projectId": project["id"], "kind": kind,
            "title": (title or "").strip() or "未命名资料", "content": content,
            "source": source.strip(), "tags": parse_tags(tags),
            "createdAt": ts, "updatedAt": ts,
        }
        items.append(doc)
        return {**docs_file, "items": items}, doc
    doc_id = note_id if kind == "note" else f"{project['id']}:{kind}"
    for doc in items:
        if doc.get("id") == doc_id and doc.get("projectId") == project["id"]:
            doc["content"] = content
            doc["updatedAt"] = max(ts, int(doc.get("updatedAt") or 0))
            if title is not None and title.strip():
                doc["title"] = title.strip()
            if tags is not None:
                doc["tags"] = parse_tags(tags)
            if source:
                doc["source"] = source.strip()
            return {**docs_file, "items": items}, doc
    doc = {
        "id": doc_id, "projectId": project["id"], "kind": kind,
        "title": (title or "").strip() or DOC_LABELS[kind], "content": content,
        "source": source.strip(), "tags": parse_tags(tags),
        "createdAt": ts, "updatedAt": ts,
    }
    items.append(doc)
    return {**docs_file, "items": items}, doc


# --- P2 inbox: agents + messages (pure helpers, unit-tested) ---

def require_agent_id(cfg: dict) -> str:
    agent_id = (cfg.get("agent_id") or "").strip()
    if not agent_id:
        raise UserError("缺少 agent_id：运行 config set agent_id <id>（如 muse-main）")
    return agent_id


def apply_register_agent(agents_file: dict, agent_id: str, name: str = "",
                         kind: str = "muse", capabilities=None, ts: int | None = None):
    ts = ts or now_ms()
    items = [dict(a) for a in agents_file["items"]]
    for agent in items:
        if agent.get("id") == agent_id:
            if name.strip():
                agent["name"] = name.strip()
            if kind:
                agent["kind"] = kind
            if capabilities is not None:
                agent["capabilities"] = parse_tags(capabilities)
            agent["lastSeenAt"] = ts
            agent["updatedAt"] = max(ts, int(agent.get("updatedAt") or 0))
            return {**agents_file, "items": items}, agent
    agent = {
        "id": agent_id, "name": name.strip() or agent_id, "kind": kind or "muse",
        "capabilities": parse_tags(capabilities),
        "lastSeenAt": ts, "createdAt": ts, "updatedAt": ts,
    }
    items.append(agent)
    return {**agents_file, "items": items}, agent


def apply_heartbeat(agents_file: dict, agent_id: str, ts: int | None = None):
    ts = ts or now_ms()
    items = [dict(a) for a in agents_file["items"]]
    for agent in items:
        if agent.get("id") == agent_id:
            agent["lastSeenAt"] = ts
            agent["updatedAt"] = max(ts, int(agent.get("updatedAt") or 0))
            return {**agents_file, "items": items}, agent
    raise UserError(f"agent「{agent_id}」尚未注册，先运行 agent register")


def apply_send_message(messages_file: dict, sender: str, to: str, kind: str,
                       subject: str, body: str, project_slug: str = "",
                       reply_to: str = "", ts: int | None = None, msg_id: str | None = None):
    if kind not in MESSAGE_KINDS:
        raise UserError(f"消息类型必须是 {' / '.join(MESSAGE_KINDS)}")
    to = to.strip()
    if to != "*" and not SLUG_RE.match(to):
        raise UserError("收件人必须是 agent_id（如 muse-alt）或 *（广播）")
    if not body.strip():
        raise UserError("消息正文不能为空")
    if len(body.encode("utf-8")) > MAX_MESSAGE_BYTES:
        raise UserError("消息正文超过 64 KB 上限，长内容请存为项目资料后在消息中引用")
    ts = ts or now_ms()
    msg = {
        "id": msg_id or str(uuid.uuid4()),
        "from": sender, "to": to, "kind": kind,
        "projectSlug": project_slug.strip(), "subject": subject.strip(),
        "body": body.strip(), "status": "unread",
        "replyTo": reply_to.strip(), "claimedBy": "", "leaseExpiresAt": 0,
        "createdAt": ts, "updatedAt": ts,
    }
    return {**messages_file, "items": [*messages_file["items"], msg]}, msg


def find_message(messages: list, msg_id: str) -> dict:
    exact = [m for m in messages if m.get("id") == msg_id]
    if exact:
        return exact[0]
    prefix = [m for m in messages if str(m.get("id") or "").startswith(msg_id)]
    if len(prefix) == 1:
        return prefix[0]
    if len(prefix) > 1:
        raise UserError(f"消息 id 前缀「{msg_id}」不唯一，请提供更长的 id")
    raise UserError(f"找不到消息「{msg_id}」")


def _is_recipient(msg: dict, agent_id: str) -> bool:
    return msg.get("to") in (agent_id, "*")


def _mutate_message(messages_file: dict, msg_id: str, fn):
    target = find_message(messages_file["items"], msg_id)
    items = []
    result = None
    for msg in messages_file["items"]:
        msg = dict(msg)
        if msg.get("id") == target.get("id"):
            result = fn(msg)
        items.append(msg)
    return {**messages_file, "items": items}, result


def apply_ack(messages_file: dict, msg_id: str, agent_id: str, ts: int | None = None):
    ts = ts or now_ms()

    def fn(msg):
        if not _is_recipient(msg, agent_id):
            raise UserError("只能确认发给自己的消息")
        if msg.get("status") == "done":
            raise UserError("该消息已完成")
        msg["status"] = "ack"
        msg["updatedAt"] = max(ts, int(msg.get("updatedAt") or 0))
        return msg

    return _mutate_message(messages_file, msg_id, fn)


def apply_claim(messages_file: dict, msg_id: str, agent_id: str,
                lease_minutes: int = 120, ts: int | None = None):
    ts = ts or now_ms()

    def fn(msg):
        if not _is_recipient(msg, agent_id):
            raise UserError("只能认领发给自己的任务")
        if msg.get("status") == "done":
            raise UserError("该消息已完成")
        holder = msg.get("claimedBy") or ""
        lease = int(msg.get("leaseExpiresAt") or 0)
        if holder and holder != agent_id and lease > ts:
            raise UserError(f"任务已被 {holder} 认领，租约未过期")
        msg["claimedBy"] = agent_id
        msg["leaseExpiresAt"] = ts + max(1, lease_minutes) * 60_000
        msg["status"] = "ack"
        msg["updatedAt"] = max(ts, int(msg.get("updatedAt") or 0))
        return msg

    return _mutate_message(messages_file, msg_id, fn)


def apply_done(messages_file: dict, msg_id: str, agent_id: str, ts: int | None = None):
    ts = ts or now_ms()

    def fn(msg):
        if not _is_recipient(msg, agent_id) and msg.get("claimedBy") != agent_id:
            raise UserError("只能完成发给自己或自己认领的消息")
        msg["status"] = "done"
        msg["leaseExpiresAt"] = 0
        msg["updatedAt"] = max(ts, int(msg.get("updatedAt") or 0))
        return msg

    return _mutate_message(messages_file, msg_id, fn)


def inbox_messages(messages: list, agent_id: str, unread_only: bool = False,
                   include_done: bool = False) -> list:
    mine = [m for m in messages if _is_recipient(m, agent_id)]
    if unread_only:
        mine = [m for m in mine if m.get("status") == "unread"]
    elif not include_done:
        mine = [m for m in mine if m.get("status") != "done"]
    return sorted(mine, key=lambda m: m.get("createdAt") or 0)


def format_message(msg: dict, timezone: str = "") -> str:
    tz = ZoneInfo(timezone) if timezone else None
    when = datetime.fromtimestamp((msg.get("createdAt") or 0) / 1000, tz=tz).strftime("%Y-%m-%d %H:%M")
    claim = f" · 认领:{msg['claimedBy']}" if msg.get("claimedBy") else ""
    project = f" · 项目:{msg['projectSlug']}" if msg.get("projectSlug") else ""
    head = (f"[{str(msg.get('id'))[:8]}] {when} {msg.get('from')} → {msg.get('to')} "
            f"({msg.get('kind')}/{msg.get('status')}{claim}{project}) {msg.get('subject') or ''}")
    return head + "\n" + "\n".join("  " + line for line in (msg.get("body") or "").splitlines())


def build_context(project: dict, docs: list, log_limit: int = 8, timezone: str = "") -> str:
    mine = [d for d in docs if d.get("projectId") == project["id"]]
    lines = [f"# {project.get('name') or project.get('slug')}（{project.get('slug')}）"]
    if project.get("description"):
        lines.append(str(project["description"]))
    for kind in SINGLETON_KINDS:
        candidates = sorted((d for d in mine if d.get("kind") == kind),
                            key=lambda d: d.get("updatedAt") or 0, reverse=True)
        text = (candidates[0].get("content") or "").strip() if candidates else ""
        lines.append(f"\n## {DOC_LABELS[kind]}\n\n{text or '（暂无）'}")
    logs = sorted((d for d in mine if d.get("kind") == "log"),
                  key=lambda d: d.get("createdAt") or 0, reverse=True)[:log_limit]
    lines.append("\n## 最近进展")
    if not logs:
        lines.append("（暂无）")
    for doc in reversed(logs):
        tz = ZoneInfo(timezone) if timezone else None
        when = datetime.fromtimestamp((doc.get("createdAt") or 0) / 1000, tz=tz).strftime("%Y-%m-%d %H:%M")
        source = f" · {doc['source']}" if doc.get("source") else ""
        lines.append(f"- [{when}{source}] {(doc.get('content') or '').strip()}")
    notes = [d for d in mine if d.get("kind") == "note"]
    if notes:
        lines.append("\n## 资料")
        for doc in sorted(notes, key=lambda d: d.get("updatedAt") or 0, reverse=True):
            lines.append(f"- {doc.get('title') or '未命名资料'}（id: {doc.get('id')}）")
    return "\n".join(lines) + "\n"


# --- workbench readable views (pure formatters, unit-tested) ---

def _tz(cfg: dict):
    return ZoneInfo(cfg.get("timezone") or DEFAULT_TIMEZONE)


def _snippet(text: str, limit: int = 80) -> str:
    flat = re.sub(r"\s+", " ", str(text or "")).strip()
    return flat if len(flat) <= limit else flat[:limit] + "…"


def sort_todos(todos: list) -> list:
    return sorted(todos, key=lambda t: (
        bool(t.get("done")),
        PRIORITY_ORDER.get(t.get("priority") or "none", 3),
        str(t.get("dueDate") or "9999-99-99"),
        t.get("createdAt") or 0,
    ))


def format_todos(todos: list, limit: int = 20, include_done: bool = False) -> str:
    items = sort_todos(todos)
    if not include_done:
        items = [t for t in items if not t.get("done")]
    total_open = sum(1 for t in todos if not t.get("done"))
    lines = [f"待办（未完成 {total_open} / 共 {len(todos)}）"]
    if not items:
        lines.append("（暂无）")
    for todo in items[:limit]:
        mark = "x" if todo.get("done") else " "
        meta = [PRIORITY_LABELS.get(todo.get("priority") or "none", "")]
        if todo.get("dueDate"):
            meta.append(f"截止 {todo['dueDate']}")
        if todo.get("project"):
            meta.append(str(todo["project"]))
        suffix = "（" + " · ".join(m for m in meta if m) + "）" if any(meta) else ""
        lines.append(f"- [{mark}] {todo.get('title') or '未命名待办'}{suffix}")
    if len(items) > limit:
        lines.append(f"…另有 {len(items) - limit} 条未显示（--limit 可调）")
    return "\n".join(lines) + "\n"


def format_notes(notes: list, limit: int = 10) -> str:
    items = sorted(notes, key=lambda n: n.get("updatedAt") or 0, reverse=True)
    lines = [f"笔记（共 {len(notes)}，按最近更新）"]
    if not items:
        lines.append("（暂无）")
    for note in items[:limit]:
        tags = " ".join("#" + str(t) for t in (note.get("tags") or []))
        lines.append(f"- {note.get('title') or '未命名笔记'}{(' ' + tags) if tags else ''}")
        snippet = _snippet(note.get("content") or "")
        if snippet:
            lines.append(f"  {snippet}")
    if len(items) > limit:
        lines.append(f"…另有 {len(items) - limit} 条未显示（--limit 可调）")
    return "\n".join(lines) + "\n"


def upcoming_events(events: list, today: str, days: int = 7) -> list:
    from datetime import date, timedelta
    start = date.fromisoformat(today)
    end = start + timedelta(days=max(0, days - 1))
    items = [e for e in events
             if start.isoformat() <= str(e.get("date") or "") <= end.isoformat()]
    return sorted(items, key=lambda e: (str(e.get("date") or ""),
                                        str(e.get("startTime") or "99:99"),
                                        e.get("createdAt") or 0))


def format_events(events: list, today: str, days: int = 7, limit: int = 20) -> str:
    items = upcoming_events(events, today, days)
    lines = [f"日程（{today} 起 {days} 天，共 {len(items)} 条）"]
    if not items:
        lines.append("（暂无）")
    for event in items[:limit]:
        when = str(event.get("date") or "")
        if event.get("startTime"):
            when += f" {event['startTime']}"
            if event.get("endTime"):
                when += f"-{event['endTime']}"
        lines.append(f"- {when} {event.get('title') or '未命名日程'}")
        snippet = _snippet(event.get("description") or "", 60)
        if snippet:
            lines.append(f"  {snippet}")
    if len(items) > limit:
        lines.append(f"…另有 {len(items) - limit} 条未显示（--limit 可调）")
    return "\n".join(lines) + "\n"


def format_today(todos: list, events: list, today: str, limit: int = 20) -> str:
    todays = [e for e in upcoming_events(events, today, 1)]
    due = [t for t in sort_todos(todos)
           if not t.get("done") and str(t.get("dueDate") or "9999") <= today]
    lines = [f"# 今日 {today}", "", "## 日程"]
    lines.append(format_events(todays, today, 1, limit).split("\n", 1)[1].rstrip()
                 if todays else "（暂无）")
    lines += ["", f"## 到期/逾期未完成待办（{len(due)}）"]
    if not due:
        lines.append("（暂无）")
    for todo in due[:limit]:
        overdue = "逾期 " if str(todo.get("dueDate") or "") < today else ""
        lines.append(f"- [ ] {todo.get('title') or '未命名待办'}（{overdue}截止 {todo.get('dueDate')}）")
    return "\n".join(lines) + "\n"


def format_overview(projects: list, todos: list, notes: list, events: list,
                    today: str, unread: int | None = None,
                    max_chars: int = 4000) -> str:
    open_todos = [t for t in todos if not t.get("done")]
    lines = [f"# Hubdesk 总览（{today}）", ""]
    counts = f"项目 {len(projects)} · 待办未完成 {len(open_todos)}/{len(todos)} · 笔记 {len(notes)} · 日程 {len(events)}"
    if unread is not None:
        counts += f" · 收件箱未读 {unread}"
    lines += [counts, "", "## 项目"]
    if projects:
        for p in sorted(projects, key=lambda x: x.get("updatedAt") or 0, reverse=True):
            desc = _snippet(p.get("description") or "", 60)
            lines.append(f"- {p.get('slug')}（{p.get('name')}）{('：' + desc) if desc else ''}")
    else:
        lines.append("（暂无）")
    lines += ["", format_today(todos, events, today, limit=10).rstrip(),
              "", format_todos(todos, limit=10).rstrip(),
              "", format_notes(notes, limit=5).rstrip()]
    text = "\n".join(lines) + "\n"
    if max_chars and len(text) > max_chars:
        text = text[:max_chars].rstrip() + "\n…（已按 --max-chars 截断）\n"
    return text


def extract_norms(projects: list, docs: list) -> str:
    project = find_project(projects, "public-memory")
    if not project:
        raise UserError("尚未同步规范：找不到 public-memory 项目")
    candidates = sorted(
        (d for d in docs if d.get("projectId") == project["id"] and d.get("kind") == "readme"),
        key=lambda d: d.get("updatedAt") or 0, reverse=True)
    text = (candidates[0].get("content") or "").strip() if candidates else ""
    if not text:
        raise UserError("public-memory 的 readme 为空，规范尚未同步")
    return text + "\n"


# --- commands ---

def read_snapshot(store: GitHubStore):
    projects, _ = store.read_json(PROJECTS_PATH)
    docs, _ = store.read_json(DOCS_PATH)
    return projects["items"], docs["items"]


def require_project(store: GitHubStore, slug: str):
    projects, _ = store.read_json(PROJECTS_PATH)
    project = find_project(projects["items"], slug)
    if not project:
        available = ", ".join(sorted(p.get("slug", "") for p in projects["items"]))
        raise UserError(f"找不到项目「{slug}」" + (f"。可用项目：{available}" if available else ""))
    return project


def check_content(content: str):
    if len(content.encode("utf-8")) > MAX_CONTENT_BYTES:
        raise UserError("内容超过 2 MB 上限")


def content_from(args) -> str:
    if getattr(args, "file", None):
        return Path(args.file).read_text(encoding="utf-8")
    if getattr(args, "content", None) is not None:
        return args.content
    raise UserError("请通过 --file 或 --content 提供内容")


def cmd_list(store, cfg, args):
    projects, _ = read_snapshot(store)
    for p in sorted(projects, key=lambda x: x.get("updatedAt") or 0, reverse=True):
        print(f"{p.get('slug')}\t{p.get('name')}\t{p.get('description') or ''}")
    return 0


def cmd_context(store, cfg, args):
    projects, docs = read_snapshot(store)
    project = find_project(projects, args.slug)
    if not project:
        raise UserError(f"找不到项目「{args.slug}」")
    if args.json:
        mine = [d for d in docs if d.get("projectId") == project["id"]]
        print(json.dumps({"project": project, "docs": mine}, ensure_ascii=False, indent=2))
    else:
        print(build_context(project, docs, args.logs, cfg.get("timezone") or ""), end="")
    return 0


def cmd_search(store, cfg, args):
    projects, docs = read_snapshot(store)
    by_id = {p["id"]: p for p in projects}
    needle = args.query.lower()
    hits = []
    for doc in docs:
        project = by_id.get(doc.get("projectId"))
        if not project:
            continue
        if args.project and project.get("slug") != args.project:
            continue
        haystack = " ".join(str(doc.get(k) or "") for k in ("title", "content", "source")).lower()
        if needle in haystack:
            hits.append((project, doc))
    for project, doc in sorted(hits, key=lambda x: x[1].get("updatedAt") or 0, reverse=True)[:50]:
        snippet = re.sub(r"\s+", " ", doc.get("content") or "")[:160]
        print(f"[{DOC_LABELS.get(doc.get('kind'), doc.get('kind'))}] {project.get('name')} ({project.get('slug')}) · {doc.get('title') or ''}\n  {snippet}")
    if not hits:
        print("没有匹配的资料")
    return 0


def cmd_init(store, cfg, args):
    slug = args.slug.strip().lower()
    if not SLUG_RE.match(slug):
        raise UserError("项目标识只能包含小写字母、数字、连字符和下划线，且以字母或数字开头")
    ts = now_ms()
    project = {
        "id": f"project:{slug}", "slug": slug,
        "name": (args.name or slug).strip(), "description": (args.description or "").strip(),
        "repoUrl": (args.repo_url or "").strip(), "tags": parse_tags(args.tags),
        "createdAt": ts, "updatedAt": ts,
    }
    templates = {
        "readme": "# 项目概览\n\n- 目标：\n- 技术栈：\n- 关键入口：\n",
        "plan": "# 计划\n\n## 当前目标\n\n\n## 里程碑\n\n- [ ] \n",
        "status": "# 当前进度\n\n## 已完成\n\n\n## 下一步\n\n\n## 阻塞项\n\n",
    }

    def add_docs(file):
        items = list(file["items"])
        changed = False
        for kind in SINGLETON_KINDS:
            doc_id = f"{project['id']}:{kind}"
            if not any(d.get("id") == doc_id for d in items):
                items.append({"id": doc_id, "projectId": project["id"], "kind": kind,
                              "title": DOC_LABELS[kind], "content": templates[kind],
                              "source": cfg["agent_id"], "tags": [],
                              "createdAt": ts, "updatedAt": ts})
                changed = True
        return {**file, "items": items} if changed else None

    projects, _ = store.read_json(PROJECTS_PATH)
    if find_project(projects["items"], slug):
        raise UserError(f"项目「{slug}」已存在")
    store.update_json(DOCS_PATH, add_docs, f"workdesk: init docs for {slug}")

    def add_project(file):
        if find_project(file["items"], slug):
            raise UserError(f"项目「{slug}」已存在")
        return {**file, "items": [*file["items"], project]}

    store.update_json(PROJECTS_PATH, add_project, f"workdesk: init project {slug}")
    print(f"已创建项目 {slug}")
    return 0


def _touch_project(store, project_id: str):
    def mutate(file):
        items = [dict(p) for p in file["items"]]
        for p in items:
            if p.get("id") == project_id:
                p["updatedAt"] = now_ms()
                return {**file, "items": items}
        return None
    store.update_json(PROJECTS_PATH, mutate, "workdesk: touch project")


def cmd_update(store, cfg, args):
    project = require_project(store, args.slug)
    content = content_from(args)
    check_content(content)
    source = args.source or cfg["agent_id"]

    def mutate(file):
        nxt, _doc = apply_update(file, project, args.kind, content, source,
                                 title=args.title, tags=args.tags, note_id=args.note_id)
        return nxt

    store.update_json(DOCS_PATH, mutate, f"workdesk: update {project['slug']}/{args.kind}")
    _touch_project(store, project["id"])
    print(f"已更新 {project['slug']} 的{DOC_LABELS[args.kind]}")
    return 0


def cmd_log(store, cfg, args):
    project = require_project(store, args.slug)
    content = Path(args.file).read_text(encoding="utf-8") if args.file else (args.text or "")
    if not content.strip():
        raise UserError("请提供进展内容")
    check_content(content)
    source = args.source or cfg["agent_id"]

    def mutate(file):
        nxt, _doc = apply_log(file, project, content.strip(), source, title=args.title or "")
        return nxt

    store.update_json(DOCS_PATH, mutate, f"workdesk: log {project['slug']}")
    _touch_project(store, project["id"])
    print(f"已为 {project['slug']} 追加一条进展")
    return 0


def cmd_ensure_shared_memory(store, cfg, args):
    """Idempotently create the muse-shared-memory project and seed singleton docs.

    Existing non-template content is never overwritten unless --force.
    """
    slug = "muse-shared-memory"
    projects, docs = read_snapshot(store)
    project = find_project(projects, slug)
    if not project:
        init_args = argparse.Namespace(slug=slug, name="Muse 私有共享记忆",
                                       description="仅 LL/FM 两个 Muse 私有共享，其他 agent 禁止读取",
                                       repo_url="", tags="memory,shared")
        cmd_init(store, cfg, init_args)
        projects, docs = read_snapshot(store)
        project = find_project(projects, slug)
    seeds = {"readme": args.readme_file, "plan": args.plan_file, "status": args.status_file}
    for kind, path in seeds.items():
        if not path:
            continue
        existing = next((d for d in docs if d.get("id") == f"{project['id']}:{kind}"), None)
        current = (existing or {}).get("content") or ""
        is_template = current.strip().startswith(("# 项目概览", "# 计划", "# 当前进度")) and len(current.strip()) < 120
        if current.strip() and not is_template and not args.force:
            print(f"跳过 {kind}：已有内容（--force 可覆盖）")
            continue
        update_args = argparse.Namespace(slug=slug, kind=kind, file=path, content=None,
                                         title=None, tags=None, note_id=None, source=None)
        cmd_update(store, cfg, update_args)
    marker = "[hubdesk-m6-seed]"
    if not any(d.get("projectId") == project["id"] and d.get("kind") == "log"
               and marker in (d.get("content") or "") for d in docs):
        log_args = argparse.Namespace(
            slug=slug, file=None, title="共享记忆初始化",
            text=f"{marker} {cfg['agent_id'] or 'agent'} 初始化 muse-shared-memory 共享记忆项目。",
            source=None)
        cmd_log(store, cfg, log_args)
    print("muse-shared-memory 已就绪")
    return 0


# --- P2 inbox commands ---

def cmd_agent(store, cfg, args):
    agent_id = require_agent_id(cfg)
    if args.action == "register":
        def mutate(file):
            nxt, _agent = apply_register_agent(
                file, agent_id, name=args.name or "", kind=args.kind or "muse",
                capabilities=args.capabilities)
            return nxt
        store.update_json(AGENTS_PATH, mutate, f"workdesk: register agent {agent_id}")
        print(f"已注册 agent {agent_id}")
        return 0
    if args.action == "heartbeat":
        def mutate(file):
            nxt, _agent = apply_heartbeat(file, agent_id)
            return nxt
        store.update_json(AGENTS_PATH, mutate, f"workdesk: heartbeat {agent_id}")
        print(f"{agent_id} 心跳已更新")
        return 0
    agents, _ = store.read_json(AGENTS_PATH)
    if not agents["items"]:
        print("暂无已注册 agent")
    for agent in sorted(agents["items"], key=lambda a: a.get("lastSeenAt") or 0, reverse=True):
        tz = ZoneInfo(cfg["timezone"]) if cfg.get("timezone") else None
        seen = datetime.fromtimestamp((agent.get("lastSeenAt") or 0) / 1000, tz=tz).strftime("%Y-%m-%d %H:%M")
        caps = ",".join(agent.get("capabilities") or [])
        print(f"{agent.get('id')}\t{agent.get('name')}\t{agent.get('kind')}\t最后在线 {seen}\t{caps}")
    return 0


def cmd_send(store, cfg, args):
    sender = require_agent_id(cfg)
    body = Path(args.file).read_text(encoding="utf-8") if args.file else (args.text or "")
    holder: dict = {}

    def mutate(file):
        nxt, msg = apply_send_message(
            file, sender, args.to, args.kind, args.subject or "", body,
            project_slug=args.project or "")
        holder["msg"] = msg
        return nxt

    store.update_json(MESSAGES_PATH, mutate, f"workdesk: message {sender} -> {args.to}")
    print(f"已发送给 {args.to}，消息 id {holder['msg']['id']}")
    return 0


def cmd_inbox(store, cfg, args):
    agent_id = require_agent_id(cfg)
    messages, _ = store.read_json(MESSAGES_PATH)
    mine = inbox_messages(messages["items"], agent_id,
                          unread_only=args.unread, include_done=args.all)
    if args.json:
        print(json.dumps(mine, ensure_ascii=False, indent=2))
        return 0
    if not mine:
        print("收件箱是空的")
        return 0
    for msg in mine:
        print(format_message(msg, cfg.get("timezone") or ""))
        print()
    return 0


def _message_action(store, cfg, args, apply_fn, verb: str, **kwargs):
    agent_id = require_agent_id(cfg)
    holder: dict = {}

    def mutate(file):
        nxt, msg = apply_fn(file, args.id, agent_id, **kwargs)
        holder["msg"] = msg
        return nxt

    store.update_json(MESSAGES_PATH, mutate, f"workdesk: {verb} message")
    msg = holder["msg"]
    print(f"已{verb}消息 {str(msg.get('id'))[:8]}（状态 {msg.get('status')}）")
    return 0


def cmd_ack(store, cfg, args):
    return _message_action(store, cfg, args, apply_ack, "确认")


def cmd_claim(store, cfg, args):
    return _message_action(store, cfg, args, apply_claim, "认领",
                           lease_minutes=args.lease_minutes)


def cmd_done(store, cfg, args):
    return _message_action(store, cfg, args, apply_done, "完成")


def cmd_reply(store, cfg, args):
    sender = require_agent_id(cfg)
    body = Path(args.file).read_text(encoding="utf-8") if args.file else (args.text or "")
    if not body.strip():
        raise UserError("请提供回复内容")
    messages, _ = store.read_json(MESSAGES_PATH)
    original = find_message(messages["items"], args.id)
    subject = args.subject or (f"Re: {original.get('subject')}" if original.get("subject") else "Re:")
    holder: dict = {}

    def mutate(file):
        nxt, msg = apply_send_message(
            file, sender, original.get("from") or "", args.kind, subject, body,
            project_slug=original.get("projectSlug") or "", reply_to=original.get("id") or "")
        holder["msg"] = msg
        return nxt

    store.update_json(MESSAGES_PATH, mutate, f"workdesk: reply {sender}")
    print(f"已回复 {original.get('from')}，消息 id {holder['msg']['id']}")
    return 0


# --- workbench readable view commands ---

def _read_collection(store, name: str) -> list:
    data, _ = store.read_json(COLLECTION_PATHS[name])
    return data["items"]


def _today_str(cfg: dict) -> str:
    return datetime.now(tz=_tz(cfg)).strftime("%Y-%m-%d")


def cmd_overview(store, cfg, args):
    projects, _docs = read_snapshot(store)
    todos = _read_collection(store, "todos")
    notes = _read_collection(store, "notes")
    events = _read_collection(store, "events")
    unread = None
    if (cfg.get("agent_id") or "").strip():
        messages, _ = store.read_json(MESSAGES_PATH)
        unread = len(inbox_messages(messages["items"], cfg["agent_id"], unread_only=True))
    if args.json:
        print(json.dumps({
            "today": _today_str(cfg), "projects": projects, "todos": todos,
            "notes": notes, "events": events, "unread": unread,
        }, ensure_ascii=False, indent=2))
        return 0
    print(format_overview(projects, todos, notes, events, _today_str(cfg),
                          unread=unread, max_chars=args.max_chars), end="")
    return 0


def cmd_today(store, cfg, args):
    todos = _read_collection(store, "todos")
    events = _read_collection(store, "events")
    print(format_today(todos, events, _today_str(cfg), limit=args.limit), end="")
    return 0


def cmd_todos(store, cfg, args):
    todos = _read_collection(store, "todos")
    if args.json:
        print(json.dumps(sort_todos(todos), ensure_ascii=False, indent=2))
        return 0
    print(format_todos(todos, limit=args.limit, include_done=args.all), end="")
    return 0


def cmd_notes(store, cfg, args):
    notes = _read_collection(store, "notes")
    if args.json:
        print(json.dumps(notes, ensure_ascii=False, indent=2))
        return 0
    print(format_notes(notes, limit=args.limit), end="")
    return 0


def cmd_events(store, cfg, args):
    events = _read_collection(store, "events")
    today = args.from_date or _today_str(cfg)
    if args.json:
        print(json.dumps(upcoming_events(events, today, args.days),
                         ensure_ascii=False, indent=2))
        return 0
    print(format_events(events, today, days=args.days, limit=args.limit), end="")
    return 0


def cmd_norms(store, cfg, args):
    projects, docs = read_snapshot(store)
    print(extract_norms(projects, docs), end="")
    return 0


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(prog="hubdesk_muse", description="Hubdesk 共享记忆 helper（Muse 版）")
    sub = parser.add_subparsers(dest="command", required=True)

    p = sub.add_parser("config"); p.add_argument("action", choices=["show", "set"])
    p.add_argument("key", nargs="?"); p.add_argument("value", nargs="?")
    sub.add_parser("list")
    p = sub.add_parser("context"); p.add_argument("slug")
    p.add_argument("--json", action="store_true"); p.add_argument("--logs", type=int, default=8)
    p = sub.add_parser("search"); p.add_argument("query"); p.add_argument("--project")
    p = sub.add_parser("init"); p.add_argument("slug")
    p.add_argument("--name"); p.add_argument("--description"); p.add_argument("--repo-url"); p.add_argument("--tags")
    p = sub.add_parser("update"); p.add_argument("slug")
    p.add_argument("--kind", required=True, choices=list(SINGLETON_KINDS) + ["note"])
    p.add_argument("--file"); p.add_argument("--content"); p.add_argument("--title")
    p.add_argument("--tags"); p.add_argument("--note-id"); p.add_argument("--source")
    p = sub.add_parser("log"); p.add_argument("slug"); p.add_argument("text", nargs="?")
    p.add_argument("--file"); p.add_argument("--title"); p.add_argument("--source")
    p = sub.add_parser("ensure-shared-memory", aliases=["ensure-personal-memory"])
    p.add_argument("--readme-file"); p.add_argument("--plan-file"); p.add_argument("--status-file")
    p.add_argument("--force", action="store_true")
    p = sub.add_parser("agent"); p.add_argument("action", choices=["register", "list", "heartbeat"])
    p.add_argument("--name"); p.add_argument("--kind", default="muse"); p.add_argument("--capabilities")
    p = sub.add_parser("send"); p.add_argument("to"); p.add_argument("text", nargs="?")
    p.add_argument("--kind", default="message", choices=list(MESSAGE_KINDS))
    p.add_argument("--subject"); p.add_argument("--project"); p.add_argument("--file")
    p = sub.add_parser("inbox")
    p.add_argument("--unread", action="store_true"); p.add_argument("--all", action="store_true")
    p.add_argument("--json", action="store_true")
    p = sub.add_parser("ack"); p.add_argument("id")
    p = sub.add_parser("claim"); p.add_argument("id")
    p.add_argument("--lease-minutes", type=int, default=120)
    p = sub.add_parser("done"); p.add_argument("id")
    p = sub.add_parser("reply"); p.add_argument("id"); p.add_argument("text", nargs="?")
    p.add_argument("--kind", default="message", choices=list(MESSAGE_KINDS))
    p.add_argument("--subject"); p.add_argument("--file")
    p = sub.add_parser("overview")
    p.add_argument("--max-chars", type=int, default=4000)
    p.add_argument("--json", action="store_true")
    p = sub.add_parser("today"); p.add_argument("--limit", type=int, default=20)
    p = sub.add_parser("todos"); p.add_argument("--limit", type=int, default=20)
    p.add_argument("--all", action="store_true"); p.add_argument("--json", action="store_true")
    p = sub.add_parser("notes"); p.add_argument("--limit", type=int, default=10)
    p.add_argument("--json", action="store_true")
    p = sub.add_parser("events"); p.add_argument("--days", type=int, default=7)
    p.add_argument("--from", dest="from_date"); p.add_argument("--limit", type=int, default=20)
    p.add_argument("--json", action="store_true")
    sub.add_parser("norms")

    args = parser.parse_args(argv)
    try:
        if args.command == "config":
            if args.action == "show":
                cfg = load_config()
                print(json.dumps({k: cfg[k] for k in ("owner", "repo", "branch", "agent_id", "credential", "timezone")},
                                 ensure_ascii=False, indent=2))
            else:
                if args.key not in ("owner", "repo", "branch", "agent_id", "credential", "timezone") or args.value is None:
                    raise UserError("用法：config set <owner|repo|branch|agent_id|credential|timezone> <值>")
                save_config({args.key: args.value})
                print(f"已保存 {args.key}")
            return 0
        cfg = load_config()
        store = GitHubStore(cfg)
        handlers = {"list": cmd_list, "context": cmd_context, "search": cmd_search,
                    "init": cmd_init, "update": cmd_update, "log": cmd_log,
                    "ensure-shared-memory": cmd_ensure_shared_memory,
                    "ensure-personal-memory": cmd_ensure_shared_memory,
                    "agent": cmd_agent, "send": cmd_send, "inbox": cmd_inbox,
                    "ack": cmd_ack, "claim": cmd_claim, "done": cmd_done,
                    "reply": cmd_reply, "overview": cmd_overview,
                    "today": cmd_today, "todos": cmd_todos, "notes": cmd_notes,
                    "events": cmd_events, "norms": cmd_norms}
        return handlers[args.command](store, cfg, args)
    except UserError as err:
        print(f"错误：{err}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
