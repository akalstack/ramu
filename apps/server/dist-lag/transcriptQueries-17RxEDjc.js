// ../../packages/shared/src/chat/toolLog.ts
var splitLines = (text) => text.replace(/\r\n?/g, "\n").replace(/\n$/, "").split("\n");
var lineCount = (text) => text ? splitLines(text).length : 0;
// ../../packages/shared/src/chat/toolPictures.ts
/** Smaller pictures stay in their event: a reference and a call would cost about as much. */
var MIN_CHARS = 8192;
/** Longer output keeps only its start. */
var MAX_TEXT = 2e3;
var TEXT_START = 1e3;
/** Clients read values out of JSON (what a preview found, for one), and the start of it would not parse. */
var JSON_TEXT = /^\s*[[{]/;
var PREFIX = "ramu-picture/";
var toolPictureUri = ({ sessionId, seq, index, toolUseId }) => PREFIX + [
	sessionId,
	String(seq),
	String(index),
	toolUseId
].map(encodeURIComponent).join("/");
/** The event with its large pictures and long output left out; the same object when it has none. */
function withoutToolPictures(sessionId, seq, event) {
	if (event.kind !== "tool-result" && event.kind !== "tool-use" || !event.content) return event;
	const { toolUseId, content } = event;
	const result = event.kind === "tool-result";
	const large = (item) => item.type === "image" ? !item.uri && (item.data?.length ?? 0) >= MIN_CHARS : result && item.type === "text" && !item.more && item.text.length > MAX_TEXT && !JSON_TEXT.test(item.text);
	if (!content.some(large)) return event;
	return {
		...event,
		content: content.map((item, index) => {
			if (!large(item)) return item;
			const reference = toolPictureUri({
				sessionId,
				seq,
				index,
				toolUseId
			});
			if (item.type === "text") return {
				...item,
				text: item.text.slice(0, TEXT_START),
				more: reference,
				lines: lineCount(item.text)
			};
			if (item.type !== "image") return item;
			const { data: _data, ...rest } = item;
			return {
				...rest,
				uri: reference
			};
		})
	};
}
var itemOf = (event, { toolUseId, index }) => event && (event.kind === "tool-result" || event.kind === "tool-use") && event.toolUseId === toolUseId ? event.content?.[index] : void 0;
/** The whole output a reference names; null when its event is another one now. */
function toolTextOf(event, reference) {
	const item = itemOf(event, reference);
	return item?.type === "text" ? item.text : null;
}
/** The picture a reference names, from the event it was left out of; null when that event is another one now. */
function toolPictureOf(event, picture) {
	const item = itemOf(event, picture);
	return item?.type === "image" && item.data ? {
		mimeType: item.mimeType,
		data: item.data
	} : null;
}
// ../../packages/shared/src/chat/ramuTools.ts
var KNOWN = /* @__PURE__ */ new Set([
	"ask_user",
	"request_action",
	"request_secret",
	"question_status",
	"close_question",
	"advisor",
	"set_goal",
	"get_goal",
	"update_goal",
	"tool_search",
	"tool_invoke",
	"tool_guide",
	"memory_search",
	"memory_read",
	"memory_save",
	"memory_update",
	"memory_forget",
	"skill_find",
	"skill_install",
	"skill_create",
	"skill_remove",
	"ci_setup",
	"live_status",
	"ship",
	"skill_update",
	"session_recall",
	"session_search",
	"review_reply",
	"review_before_pull_request",
	"change_review_reply",
	"routine_create",
	"routine_update",
	"routine_list",
	"routine_run_now",
	"routine_delete",
	"agent_models",
	"background_terminal_launch",
	"background_terminal_list",
	"background_terminal_inspect",
	"background_terminal_wait",
	"background_terminal_stop",
	"background_wait",
	"terminal_list",
	"terminal_read",
	"artifact_preview",
	"artifact_publish",
	"artifact_show",
	"artifact_read",
	"artifact_get",
	"artifact_records",
	"artifact_published",
	"artifact_run",
	"run_script",
	"browser_cancel_download",
	"browser_click",
	"browser_close",
	"browser_diagnostics",
	"browser_dialog_status",
	"browser_downloads",
	"browser_drag",
	"browser_handle_dialog",
	"browser_hover",
	"browser_list",
	"browser_navigate",
	"browser_open",
	"browser_prepare_download",
	"browser_present",
	"browser_press",
	"browser_profiles",
	"browser_record_start",
	"browser_request_access",
	"browser_resize",
	"browser_save_download",
	"browser_screenshot",
	"browser_scroll",
	"browser_select",
	"browser_set_appearance",
	"browser_snapshot",
	"browser_status",
	"browser_type",
	"browser_upload",
	"browser_wait",
	"computer_click",
	"computer_close",
	"computer_drag",
	"computer_key",
	"computer_observe",
	"computer_open",
	"computer_scroll",
	"computer_status",
	"computer_type",
	"draft_review",
	"files_backup",
	"files_trash",
	"files_undo",
	"storage_free",
	"storage_status",
	"tool_suggest",
	"project_add",
	"project_create",
	"project_list",
	"propose_theme",
	"pull_request_comment",
	"pull_request_edit_comment",
	"pull_request_list",
	"pull_request_link",
	"pull_request_open",
	"pull_request_unlink",
	"pull_request_merge",
	"pull_request_react",
	"pull_request_reply",
	"pull_request_rerun_checks",
	"pull_request_resolve",
	"pull_request_review",
	"pull_request_reviewers",
	"pull_request_state",
	"pull_request_threads",
	"pull_request_update",
	"pull_request_view",
	"recording_pictures",
	"recording_stop",
	"resources_free",
	"resources_status",
	"review_drafts",
	"settings_change",
	"settings_find",
	"show_ui",
	"status",
	"test_device_drag",
	"test_device_install",
	"test_device_key",
	"test_device_launch",
	"test_device_list",
	"test_device_logs",
	"test_device_observe",
	"test_device_open",
	"test_device_open_link",
	"test_device_record_start",
	"test_device_rotate",
	"test_device_scroll",
	"test_device_stop",
	"test_device_tap",
	"test_device_type",
	"thread_answer",
	"thread_archive",
	"thread_board",
	"thread_continue_in_worktree",
	"thread_deliver",
	"thread_done",
	"thread_list",
	"thread_message",
	"thread_reopen",
	"thread_start",
	"thread_status",
	"thread_unarchive",
	"thread_update"
]);
/** Calls whose result Ramu already draws somewhere else in the chat: a card, the question dock, the goal tray. */
var OWN_UI = /* @__PURE__ */ new Set([
	"ask_user",
	"question_status",
	"close_question",
	"advisor",
	"show_ui",
	"routine_create",
	"routine_update"
]);
var record = (value) => value && typeof value === "object" && !Array.isArray(value) ? value : {};
var parse = (text) => {
	if (!text) return void 0;
	try {
		return JSON.parse(text);
	} catch {
		return;
	}
};
var text = (value) => typeof value === "string" && value.trim() ? value.trim() : void 0;
/**
* The bare tool in an OpenCode name: `ramu_<tool>` for the tools it lists directly, `ramu_tools_<tool>` for the rest,
* reached through its execute tool.
*/
var openCodeRamuName = (name) => /^ramu_(?:tools_)?(.+)$/.exec(name)?.[1];
/**
* Which Ramu tool a call is, however the provider names it: Claude's `mcp__ramu__x`, Codex's `x` on the `ramu` server,
* OpenCode's `ramu_x`, Antigravity's `mcp_ramu_x`.
*/
function ramuTool(tool) {
	const claude = /^mcp__ramu__(.+)$/.exec(tool.name)?.[1];
	const opencode = openCodeRamuName(tool.name);
	const antigravity = /^mcp_ramu_(.+)$/.exec(tool.name)?.[1];
	const name = claude ?? (opencode && KNOWN.has(opencode) ? opencode : void 0) ?? (antigravity && KNOWN.has(antigravity) ? antigravity : void 0) ?? (tool.summary === "ramu" ? tool.name : void 0);
	if (!name || !KNOWN.has(name)) return null;
	const args = record(parse(tool.input) ?? (tool.summary.startsWith("{") ? parse(tool.summary) : void 0));
	if (name === "tool_invoke") {
		const inner = text(args.name);
		return inner && inner !== "tool_invoke" ? {
			name: inner,
			args: record(args.arguments)
		} : {
			name,
			args
		};
	}
	return {
		name,
		args
	};
}
/** True when the call is Ramu's own and its outcome already has a place in the chat. */
var ramuToolHasOwnUi = (tool) => {
	const call = ramuTool(tool);
	return !!call && OWN_UI.has(call.name);
};
// ../../packages/shared/src/chat/earlierWork.ts
/**
* Bookkeeping neither app draws, such as the context size after each call. It stays, and never splits a run: the steps
* on both sides of it read as one.
*/
var UNSEEN = /* @__PURE__ */ new Set([
	"context",
	"usage",
	"title",
	"queue",
	"request-resolved",
	"question-state"
]);
/** Artifact rows are read from their calls' own input and results, by name even when the catalog made the call. */
var READ_BY_NAME = /artifact_|tool_invoke/;
/**
* `rows` with each run of finished work up to `edge` as one marker. A call goes only together with its result, and
* stays when it failed or is still running (failures are never out of sight), when another row stands on it (`keep`, the calls that started helpers), or
* when a helper made it, since that helper's own screen reads it.
*/
function leaveOutWork(rows, edge, keep) {
	const calls = /* @__PURE__ */ new Map();
	for (const { seq, event } of rows) {
		if (seq > edge || event.agentId || event.kind !== "tool-use" && event.kind !== "tool-result") continue;
		const call = calls.get(event.toolUseId) ?? {};
		calls.set(event.toolUseId, call);
		if (event.kind === "tool-use") {
			call.used = true;
			if (READ_BY_NAME.test(event.name) || event.status === "failed") call.kept = true;
		} else {
			call.done = !event.running;
			if (event.isError || event.status === "failed") call.kept = true;
		}
	}
	const leaves = ({ seq, event }) => {
		if (seq > edge || event.agentId) return false;
		if (event.kind === "thinking") return true;
		if (event.kind !== "tool-use" && event.kind !== "tool-result") return false;
		const call = calls.get(event.toolUseId);
		return !!call?.used && !!call.done && !call.kept && !keep.has(event.toolUseId);
	};
	const shown = [];
	for (let start = 0; start < rows.length; start++) {
		if (!leaves(rows[start])) {
			shown.push(rows[start]);
			continue;
		}
		let end = start;
		for (let next = start + 1; next < rows.length; next++) if (leaves(rows[next])) end = next;
		else if (!UNSEEN.has(rows[next].event.kind)) break;
		const between = rows.slice(start, end + 1);
		const run = between.filter(leaves);
		const steps = run.filter(({ event }) => event.kind === "tool-use" && !ramuToolHasOwnUi(event)).length;
		if (steps || run.some(({ event }) => event.kind === "thinking" && event.text.trim())) {
			const at = run.find(({ event }) => event.at !== void 0)?.event.at;
			const endedAt = run.findLast(({ event }) => event.at !== void 0)?.event.at;
			shown.push({
				seq: run[0].seq - .5,
				event: {
					kind: "earlier-work",
					from: run[0].seq,
					to: run.at(-1).seq,
					steps,
					...at === void 0 ? {} : { at },
					...endedAt === void 0 ? {} : { endedAt }
				}
			});
		}
		shown.push(...between.filter((row) => !leaves(row)));
		start = end;
	}
	return shown;
}
/** The most rows one read of earlier work asks for. */
var MAX_WORK_ROWS = 2e3;
// src/agent/transcriptQueries.ts
/** The most serialized transcript rows `changes` replays before it sends a snapshot instead. */
var MAX_CHANGE_BYTES = 4e6;
function readTranscript(db, job) {
	const { sessionId: id } = job;
	const head = db.prepare("SELECT COALESCE(MAX(rev), 0) AS rev, COALESCE(MAX(seq), 0) AS seq FROM agent_events WHERE session_id = ?").get(id);
	const parse = ({ seq, event }) => {
		const parsed = JSON.parse(event);
		return {
			seq,
			event: job.later ? withoutToolPictures(id, seq, parsed) : parsed
		};
	};
	const all = (after = 0) => db.prepare("SELECT seq, event FROM agent_events WHERE session_id = ? AND seq > ? ORDER BY seq").all(id, after).map(parse);
	if (job.kind === "events") return {
		head,
		events: all()
	};
	if (job.kind === "tail") return {
		head,
		...readTail(db, job, all)
	};
	if (job.kind === "work") return {
		head,
		partial: true,
		events: readWork(db, job).map(parse)
	};
	/** A snapshot's rows with earlier work left out, for a client that reads it when opened. */
	const brief = (rows) => job.later && head.seq > 600 ? leaveOutWork(rows, head.seq - 600, helperCalls(db, id)) : rows;
	const { cursor, knownLastSeq, limit = 2e3, maxBytes = MAX_CHANGE_BYTES, paged = false, snapshotAfter } = job;
	/**
	* As many rows as fit the bounds, and always one, so a single oversized row cannot stall the catch-up. Rows are read
	* one at a time, and counted as they will be sent, so nothing past the bound is read and a picture left out takes none.
	*/
	const take = (sql, from) => {
		const events = [];
		let bytes = 0;
		let last = 0;
		for (const row of db.prepare(sql).iterate(id, from)) {
			if (events.length === limit) return {
				events,
				bytes,
				last,
				more: true
			};
			const parsed = parse(row);
			const size = job.later ? JSON.stringify(parsed.event).length : row.event.length;
			if (events.length && bytes + size > maxBytes) return {
				events,
				bytes: bytes + size,
				last,
				more: true
			};
			bytes += size;
			last = row.rev;
			events.push(parsed);
		}
		return {
			events,
			bytes,
			last,
			more: false
		};
	};
	const changed = cursor > 0 && cursor <= head.rev && knownLastSeq <= head.seq ? take("SELECT seq, event, rev FROM agent_events WHERE session_id = ? AND rev > ? ORDER BY rev", cursor) : null;
	if (changed && !changed.more && changed.bytes <= maxBytes && !(paged && snapshotAfter)) return {
		head,
		events: changed.events,
		delta: true,
		changes: {
			reset: false,
			cursor: head.rev
		}
	};
	if (changed && paged && (changed.more || changed.bytes > maxBytes)) return {
		head,
		events: changed.events,
		delta: true,
		changes: {
			reset: false,
			cursor: changed.last,
			more: true
		}
	};
	if (paged && snapshotAfter !== void 0) {
		const page = take("SELECT seq, event, rev FROM agent_events WHERE session_id = ? AND seq > ? ORDER BY seq", snapshotAfter);
		return {
			head,
			events: brief(page.events),
			changes: {
				reset: snapshotAfter === 0,
				cursor: head.rev,
				...page.more ? {
					more: true,
					after: page.events.at(-1).seq
				} : {}
			}
		};
	}
	return {
		head,
		events: brief(all()),
		changes: {
			reset: true,
			cursor: head.rev
		}
	};
}
/** The calls that started helpers: a helper's place in the thread is its call's. */
function helperCalls(db, id) {
	const rows = db.prepare("SELECT DISTINCT json_extract(event, '$.toolUseId') AS call FROM agent_events WHERE session_id = ? AND json_extract(event, '$.kind') = 'agent'").all(id);
	return new Set(rows.flatMap(({ call }) => call ? [call] : []));
}
function readWork(db, { sessionId: id, from, to }) {
	const rows = db.prepare("SELECT seq, event FROM agent_events WHERE session_id = ? AND seq BETWEEN ? AND ? ORDER BY seq").all(id, from, to);
	const open = /* @__PURE__ */ new Set();
	for (const row of rows) {
		const event = JSON.parse(row.event);
		if (event.kind === "tool-use") open.add(event.toolUseId);
		else if (event.kind === "tool-result") open.delete(event.toolUseId);
	}
	const resultOf = db.prepare("SELECT seq, event FROM agent_events WHERE session_id = ? AND json_extract(event, '$.kind') = 'tool-result' AND seq > ? AND json_extract(event, '$.toolUseId') = ? ORDER BY seq LIMIT 1");
	for (const call of open) {
		const row = resultOf.get(id, to, call);
		if (row) rows.push(row);
	}
	return rows;
}
function readTail(db, { sessionId: id, maxRows = 300, maxBytes = 524288 }, rowsAfter) {
	const sizes = db.prepare("SELECT seq, length(CAST(event AS BLOB)) AS size FROM agent_events WHERE session_id = ? ORDER BY seq DESC LIMIT ?").all(id, maxRows);
	let from = sizes[0]?.seq ?? 0;
	let bytes = 0;
	for (const row of sizes) {
		if ((bytes += row.size) > maxBytes && row !== sizes[0]) break;
		from = row.seq;
	}
	const first = db.prepare("SELECT MIN(seq) AS seq FROM agent_events WHERE session_id = ?").get(id);
	const complete = first.seq === null || from <= first.seq;
	return {
		complete,
		events: rowsAfter(((complete ? void 0 : db.prepare("SELECT seq FROM agent_events WHERE session_id = ? AND json_extract(event, '$.kind') = 'user' AND seq >= ? ORDER BY seq LIMIT 1").get(id, from)?.seq) ?? from) - 1)
	};
}
/** A `changes` read as clients are given it. `revision` is the live event count it was read at. */
var changesOf = ({ head, events, changes }, revision) => ({
	...changes,
	lastSeq: head.seq,
	revision,
	events
});
var tailOf = ({ complete, events }) => ({
	complete: complete === true,
	events
});
/**
* A read made elsewhere, with what has been written since. Those rows were already announced to clients, so without
* this an older answer arriving after them would put back what they replaced, or drop what they added.
*/
function withNewer(read, newer) {
	if (!newer.length) return read;
	const latest = new Map(newer.map((row) => [row.seq, row]));
	const events = read.events.map((row) => {
		const found = latest.get(row.seq);
		latest.delete(row.seq);
		return found ?? row;
	});
	if (!read.changes?.more && !read.partial) {
		for (const row of latest.values()) if (read.delta || row.seq > read.head.seq) events.push(row);
	}
	return {
		...read,
		events,
		head: {
			...read.head,
			seq: Math.max(read.head.seq, ...newer.map((row) => row.seq))
		}
	};
}
export { MAX_WORK_ROWS as a, toolPictureOf as c, withNewer as i, toolTextOf as l, readTranscript as n, openCodeRamuName as o, tailOf as r, ramuTool as s, changesOf as t, withoutToolPictures as u };
