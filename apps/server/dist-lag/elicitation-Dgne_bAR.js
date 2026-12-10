import { n as matchesAutoCommandRule, t as AUTO_COMMAND_DEFAULTS } from "./autoCommandRules-Bm9dhBMJ.js";
import { createHash } from "node:crypto";
import { ElicitRequestFormParamsSchema } from "@modelcontextprotocol/sdk/types.js";
import { AjvJsonSchemaValidator } from "@modelcontextprotocol/sdk/validation/ajv";
// ../../packages/shared/src/startedThreads.ts
/** No rules yet: any provider, Automatic for every size, and switching for clearly more room. */
var DEFAULT_STARTED_THREAD_RULES = {
	providers: [],
	strong: null,
	mid: null,
	small: null,
	switchProviders: "room"
};
/** Each task size as Settings › Models › Models for started threads names it. */
var TASK_SIZE_LABELS = {
	strong: "Large tasks: design, security, debugging",
	mid: "Routine changes",
	small: "Small tasks: renames, docs, lookups"
};
/** Each switch rule as that setting offers it. */
var PROVIDER_SWITCH_LABELS = {
	room: "When another has clearly more room",
	limit: "Only when one is at its limit",
	never: "Never"
};
/**
* The person's rules for started threads, from stored preferences of any age: before the rules existed, Balance across
* providers off meant moving only at a limit, which the switch rule keeps.
*/
function startedThreadRules(preferences) {
	const saved = preferences.startedThreads;
	if (saved) return {
		...DEFAULT_STARTED_THREAD_RULES,
		...saved
	};
	return {
		...DEFAULT_STARTED_THREAD_RULES,
		switchProviders: preferences.balanceProviders === false ? "limit" : "room"
	};
}
/**
* The providers a project's started threads may run on, or null for any: the person's allowed list, narrowed to the
* project's own provider when one is set. A project provider outside the list leaves it the only one, as the narrower
* rule.
*/
function allowedProviders(preferences, projectId) {
	const project = projectId ? preferences.projectProviders?.[projectId] : void 0;
	if (project) return /* @__PURE__ */ new Set([project]);
	const list = startedThreadRules(preferences).providers;
	return list.length ? new Set(list) : null;
}
/** Whether a provider is allowed by `allowedProviders`' answer. */
var providerAllowed = (allowed, provider) => !allowed || allowed.has(provider);
// ../../packages/shared/src/workspaceDefaults.ts
var DEFAULT_WORKSPACE_PREFERENCES = {
	defaultCheckoutMode: "worktree",
	worktreeBranchNaming: "fixed",
	worktreeBranchPrefix: "ramu/",
	worktreeBranchInstructions: ""
};
function validBranchName(name) {
	return name.length > 0 && name.length <= 200 && /^[A-Za-z0-9][A-Za-z0-9/_\-.]*$/.test(name) && !name.includes("..") && !name.includes("//") && name.split("/").every((part) => part.length > 0 && !part.startsWith(".") && !part.endsWith(".") && !part.endsWith(".lock")) && name !== "HEAD";
}
function validBranchPrefix(prefix) {
	return prefix.length <= 120 && (prefix === "" || validBranchName(`${prefix.replace(/\/$/, "")}/task`));
}
function branchForTitle(title, prefix = "ramu/") {
	if (!validBranchPrefix(prefix)) throw new Error("Invalid Git branch prefix");
	const slug = title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40).replace(/-+$/, "") || "task";
	return `${prefix ? `${prefix.replace(/\/$/, "")}/` : ""}${slug}`;
}
// ../../packages/shared/src/types/fallback.ts
var DEFAULT_ADVISOR_PREFERENCES = {
	enabled: false,
	step: null
};
var DEFAULT_PULL_REQUEST_REVIEW_PREFERENCES = {
	enabled: false,
	step: null
};
var DEFAULT_FALLBACK_PREFERENCES = {
	switchAt: null,
	autoResume: true
};
// ../../packages/shared/src/types/goal.ts
var DEFAULT_GOAL_PREFERENCES = {
	mode: "auto",
	maxTurns: 10,
	native: true,
	providerOverrides: {
		codex: "default",
		"claude-code": "default",
		opencode: "default",
		cursor: "default"
	}
};
/**
* Which providers have a /goal loop Ramu can drive. `on`: used unless the person turns it off. `opt-in`: used only when
* the person turns it on for that provider (its loop is known to misbehave). Absent: Ramu's own loop always.
*/
var NATIVE_GOAL_SUPPORT = {
	codex: "on",
	"claude-code": "on",
	opencode: "on",
	cursor: "opt-in"
};
/** Whether goals on `provider` should be driven by its own /goal loop, by the settings alone. */
function wantsNativeGoal(preferences, provider) {
	if (!(provider in NATIVE_GOAL_SUPPORT)) return false;
	const support = NATIVE_GOAL_SUPPORT[provider];
	const override = preferences.providerOverrides?.[provider];
	if (override === "on" || override === "off") return override === "on";
	return support === "on" && preferences.native !== false;
}
/** The automatic follow-up turns this goal may take: its own limit when the person set one, else Settings'. */
function goalTurnLimit(goal, preferences) {
	return goal.maxTurns === void 0 ? preferences.maxTurns : goal.maxTurns;
}
// ../../packages/shared/src/types/intelligence.ts
var DEFAULT_INTELLIGENCE_PREFERENCES = {
	toolSearch: true,
	crossThreadRecall: true,
	learning: "auto",
	maintenanceModel: null,
	upkeepModel: null,
	dailyReviews: 5,
	archiveSkillDays: 90
};
// ../../packages/shared/src/types/memory.ts
var DEFAULT_MEMORY_PREFERENCES = {
	enabled: true,
	dream: true,
	staleAfterDays: 90
};
var MEMORY_KINDS = [
	"user",
	"feedback",
	"project",
	"reference"
];
/** Where memories can be imported from; `file` is a file or folder the person names. */
var MEMORY_IMPORT_TOOLS = [
	"hermes",
	"openclaw",
	"claude-code",
	"codex",
	"gemini",
	"claude-mem",
	"engram",
	"basic-memory",
	"file"
];
// ../../packages/shared/src/chat/noticeRouting.ts
/**
* What a notice is about. `done`, `failed` and `input` are a thread's own; `scheduled` is a routine's run; `incident` a
* live address that stopped answering; `check` a failing check on the person's pull request; `review` a review asked
* of them; `usage` a provider plan near its limit; `artifacts` an artifact's own notification; `quiet` something that
* went quiet (a pull request, mail or thread waiting for days).
*/
var NOTICE_KINDS = [
	"input",
	"failed",
	"done",
	"scheduled",
	"incident",
	"check",
	"review",
	"usage",
	"artifacts",
	"quiet"
];
var REACH_ME_ON = /^(phone|channel:[A-Za-z0-9-]{1,100})$/;
/** The channel a Reach me on value names, or null for the phone. */
var reachChannel = (on) => on.startsWith("channel:") ? on.slice(8) : null;
var DEFAULT_QUIET_UNTIL_NEEDED = {
	checkEveryHours: 4,
	afterDays: 3,
	onlyUrgent: false
};
var DEFAULT_NOTIFICATION_PREFERENCES = {
	reachMeOn: "phone",
	quietHours: {
		enabled: false,
		start: "22:00",
		end: "07:00"
	},
	secondTry: true,
	muted: [],
	quietUntilNeeded: DEFAULT_QUIET_UNTIL_NEEDED
};
/** Kinds of notice that still reach the person with Only urgent on: what stops or breaks work. */
var URGENT_NOTICE_KINDS = [
	"input",
	"failed",
	"incident",
	"check"
];
/** Whether a notice of this kind goes out under the person's Quiet until needed; one at a time they chose always does. */
var urgentEnough = (preferences, kind, chosen) => !preferences.quietUntilNeeded.onlyUrgent || chosen || URGENT_NOTICE_KINDS.includes(kind);
/** A thread's own notices: it finished, failed or needs input. */
var THREAD_NOTICES = [
	"done",
	"failed",
	"input"
];
/** The muted kinds with a thread's own notices all turned on or all off, other kinds as they were. */
function withThreadNotices(muted, on) {
	const others = muted.filter((kind) => !THREAD_NOTICES.includes(kind));
	return on ? others : [...others, ...THREAD_NOTICES];
}
/** Notices this close to the last one sent arrive together as one. */
var MERGE_MS = 12e4;
/** How long an approval or question waits before its second try. */
var SECOND_TRY_MS = 36e5;
/**
* The one place a notice goes, in order: the app the person is using right now (its own banner, nothing else), where the
* request came from, otherwise **Reach me on**.
*/
function noticePlace(input) {
	if (input.present) return { kind: "in-app" };
	if (input.origin) return {
		kind: "origin",
		origin: input.origin
	};
	return {
		kind: "reach",
		on: input.reachMeOn
	};
}
/**
* Where a blocker's second try goes: somewhere the first did not. After the app's own banner that is Reach me on; after
* a channel, the phone; after the phone, `channel` (the owner's direct messages on a linked channel), or nowhere when
* no channel is linked.
*/
function secondTryPlace(first, reachMeOn, channel) {
	if (first.kind === "in-app") return {
		kind: "reach",
		on: reachMeOn
	};
	if (first.kind === "origin" || reachChannel(first.on)) return {
		kind: "reach",
		on: "phone"
	};
	return channel ? {
		kind: "reach",
		on: `channel:${channel}`
	} : null;
}
var minutesOf = (time) => {
	const match = /^(\d{2}):(\d{2})$/.exec(time);
	return match ? Number(match[1]) * 60 + Number(match[2]) : null;
};
/**
* When the quiet hours `now` falls in end, as a timestamp, or null outside them. `chosen` is a time the person set for
* this notice themselves (a reminder at 23:00); one set inside quiet hours goes out on time.
*/
function quietUntil(quiet, now, chosen) {
	const start = minutesOf(quiet.start);
	const end = minutesOf(quiet.end);
	if (!quiet.enabled || start === null || end === null || start === end) return null;
	const date = new Date(now);
	const minute = date.getHours() * 60 + date.getMinutes();
	if (!(start < end ? minute >= start && minute < end : minute >= start || minute < end)) return null;
	if (chosen !== void 0 && quietUntil(quiet, chosen) !== null) return null;
	const until = new Date(date.getFullYear(), date.getMonth(), date.getDate(), Math.floor(end / 60), end % 60);
	if (until.getTime() <= now) until.setDate(until.getDate() + 1);
	return until.getTime();
}
var PHRASES = {
	input: ["thread needs you", "threads need you"],
	failed: ["thread stopped with an error", "threads stopped with an error"],
	done: ["thread finished", "threads finished"],
	scheduled: ["routine update", "routine updates"],
	incident: ["live app is down", "live apps are down"],
	check: ["pull request has failing checks", "pull requests have failing checks"],
	review: ["review is waiting on you", "reviews are waiting on you"],
	usage: ["plan is near its limit", "plans are near their limits"],
	artifacts: ["artifact notification", "artifact notifications"],
	quiet: ["item has gone quiet", "items have gone quiet"]
};
/**
* One line for notices that arrive together, most urgent kind first: "3 threads finished", or "2 threads need you, 1
* thread finished". Host-made push text, the same for every phone.
*/
function mergedNoticeText(kinds) {
	return NOTICE_KINDS.flatMap((kind) => {
		const count = kinds.filter((entry) => entry === kind).length;
		return count ? [`${count} ${PHRASES[kind][count === 1 ? 0 : 1]}`] : [];
	}).join(", ");
}
// ../../packages/shared/src/types/settings.ts
var DEFAULT_TEST_DEVICE_PREFERENCES = {
	iosModel: null,
	androidModel: null,
	keepWarm: false,
	maxRunning: null,
	slim: false
};
var SIDEBAR_WIDTH_RANGE = [252, 560];
var DEFAULT_APP_PREFERENCES = {
	...DEFAULT_WORKSPACE_PREFERENCES,
	agentBrowser: {
		agentBrowser: "integrated",
		providerOverrides: {},
		defaultProfileId: "default"
	},
	language: "system",
	accent: "violet",
	fontFamily: "theme",
	fontSize: 14,
	fontSmoothing: true,
	reduceMotion: false,
	defaultMarkdownView: "preview",
	editorFontSize: 13,
	terminalFontSize: 12,
	previewTabs: true,
	pullMode: "rebase",
	autoPull: true,
	removeAgentCredits: true,
	localCrashReports: false,
	shareUsage: false,
	commitStyle: "conventional",
	commitInstructions: "",
	defaultCommitAction: "commit",
	defaultCommitBranch: "new-branch",
	commitModel: null,
	asideModel: null,
	autoTitles: true,
	titleModel: null,
	cleanupArchivedDays: 30,
	terminalTabPosition: "top",
	defaultTerminalDock: "bottom",
	defaultAccess: "full",
	defaultAutoFallback: true,
	favoriteModels: [],
	visibleModels: {},
	notifications: DEFAULT_NOTIFICATION_PREFERENCES,
	resumeChatsOnRestart: true,
	asyncQuestions: true,
	suggestNextMessage: false,
	suggestTools: true,
	providerBinaries: {},
	providerUpdateChecks: true,
	appUpdateChecks: true,
	updateWait: true,
	appAutoUpdate: true,
	keepAwake: false,
	agentsAtOnce: null,
	heavyCommandsAtOnce: null,
	testDevices: DEFAULT_TEST_DEVICE_PREFERENCES,
	fallback: DEFAULT_FALLBACK_PREFERENCES,
	advisor: DEFAULT_ADVISOR_PREFERENCES,
	pullRequestReview: DEFAULT_PULL_REQUEST_REVIEW_PREFERENCES,
	goals: DEFAULT_GOAL_PREFERENCES,
	memory: DEFAULT_MEMORY_PREFERENCES,
	intelligence: DEFAULT_INTELLIGENCE_PREFERENCES,
	includeTabContext: true,
	threadsStartThreads: true,
	threadsAnswerQuestions: true,
	threadsPerRequest: 12,
	warmHelpers: true,
	modelPerTask: true,
	balanceProviders: true,
	startedThreads: DEFAULT_STARTED_THREAD_RULES,
	neverPaidOverage: true,
	projectProviders: {},
	autonomy: {},
	browserControl: true,
	modelCatalogLookups: true,
	newModelNotices: true,
	holidayCountry: null,
	liveViewDesktop: true,
	sidebarWidth: 340,
	busyMessageAction: "steer"
};
/**
* The sections that show something other than the Threads section's thread: the threads overview (`work`),
* routines, issues, pull requests, artifacts, Needs you and Usage. The phone's Work tabs are the first few of them.
*/
var GLOBAL_PAGES = [
	...[
		"work",
		"routines",
		"issues",
		"pulls",
		"artifacts"
	],
	"needs-you",
	"customize",
	"usage"
];
// ../../packages/shared/src/types/workspace.ts
/** Internal scope ID; omitted from the user project list. */
var NO_PROJECT = "no-project";
// src/agent/permissionCommands.ts
/** Only offer prefixes for a single simple command, never a shell program or compound expression. */
function commandPatterns(command) {
	if (typeof command !== "string" || /[\n\r;&|`$<>()[\]{}\\#]/.test(command)) return [];
	const words = command.trim().split(/\s+/);
	const executable = words[0] ?? "";
	if (!/^[a-zA-Z][\w.-]*$/.test(executable) || /^(?:ba|z|da|fi|c|k)?sh$|^(?:env|sudo|doas|eval|exec|command|xargs)$/.test(executable)) return [];
	const subcommand = words[1];
	return [...subcommand && /^[a-zA-Z][\w-]*$/.test(subcommand) ? [`${executable} ${subcommand} *`] : [], `${executable} *`];
}
function matchesCommand(pattern, command) {
	if (!/^[a-zA-Z][\w.-]*(?: [a-zA-Z][\w-]*)* \*$/.test(pattern)) return false;
	if (!command || !commandPatterns(command).length) return false;
	const prefix = pattern.slice(0, -2);
	const normalized = command.trim().replace(/\s+/g, " ");
	return normalized === prefix || normalized.startsWith(prefix + " ");
}
// src/agent/permissionApprovals.ts
/** Match complete inputs, not truncated display text or a broad tool-name allowlist. */
function permissionKey(tool, input) {
	const stable = (value) => Array.isArray(value) ? value.map(stable) : value && typeof value === "object" ? Object.fromEntries(Object.entries(value).sort(([a], [b]) => a.localeCompare(b)).map(([key, item]) => [key, stable(item)])) : value;
	return createHash("sha256").update(JSON.stringify([tool, stable(input)])).digest("hex");
}
var destinationAction = (destinationKey) => `destination:${createHash("sha256").update(destinationKey).digest("hex")}`;
/** Ramu-owned approvals are scoped to this installation's user, optionally one project. */
var PermissionApprovals = class {
	db;
	constructor(db) {
		this.db = db;
	}
	ensureAntigravityDefaults() {
		const marker = "permission-defaults:v2:antigravity-auto";
		if (this.db.prepare("SELECT 1 FROM app_state WHERE key = ?").get(marker)) return;
		this.db.exec("SAVEPOINT permission_defaults");
		try {
			for (const rule of AUTO_COMMAND_DEFAULTS) this.remember("antigravity", `builtin:${rule.id}`, "user", void 0, {
				...rule,
				builtin: rule.id,
				autoOnly: true
			});
			this.db.prepare("INSERT INTO app_state (key, value) VALUES (?, ?)").run(marker, "initialized");
			this.db.exec("RELEASE permission_defaults");
		} catch (error) {
			this.db.exec("ROLLBACK TO permission_defaults; RELEASE permission_defaults");
			throw error;
		}
	}
	clear(removal = { scope: "all" }, { includeBuiltins = true } = {}) {
		if (removal.scope === "project" && !removal.projectId) throw new Error("Choose a project.");
		for (const rule of this.list()) {
			if (!includeBuiltins && rule.builtin) continue;
			if (removal.scope === "all" || rule.scope === removal.scope && (removal.scope !== "project" || rule.projectId === removal.projectId) || removal.scope === "projects" && rule.scope === "project") this.remove(rule.id);
		}
	}
	list() {
		return this.db.prepare("SELECT key, value FROM app_state WHERE key LIKE 'permission-approval:v1:%'").all().flatMap(({ key, value }) => {
			try {
				const [provider, , scope, projectId] = JSON.parse(key.slice(23));
				const meta = JSON.parse(value);
				const project = projectId ? this.db.prepare("SELECT name FROM projects WHERE id = ?").get(projectId) : void 0;
				return [{
					id: key,
					provider,
					scope,
					...projectId ? {
						projectId,
						projectName: project?.name ?? projectId
					} : {},
					label: meta.label,
					pattern: meta.pattern,
					behavior: meta.behavior,
					autoOnly: meta.autoOnly,
					builtin: meta.builtin,
					...meta.destination ? { destination: true } : {},
					createdAt: meta.createdAt
				}];
			} catch {
				return [];
			}
		});
	}
	listSaved() {
		return this.list().filter((rule) => !rule.builtin);
	}
	removeSaved(id) {
		if (this.list().some((rule) => rule.id === id && rule.builtin)) throw new Error("Predefined Auto rules are managed by Ramu.");
		this.remove(id);
	}
	remove(id) {
		if (!id.startsWith("permission-approval:v1:")) throw new Error("Invalid approval rule.");
		this.db.prepare("DELETE FROM app_state WHERE key = ?").run(id);
	}
	find(provider, action, project, command, access) {
		const rules = this.list().filter((rule) => rule.provider === provider && (rule.scope === "user" || rule.projectId === project) && (!rule.autoOnly || access === "auto"));
		const matches = (rule) => rule.builtin ? !!command && matchesAutoCommandRule(rule.builtin, command) : rule.id === this.key(provider, action, rule.scope, project) || !!rule.pattern && matchesCommand(rule.pattern, command);
		return rules.find((rule) => rule.behavior === "ask" && matches(rule)) ?? rules.find((rule) => rule.scope === "project" && matches(rule)) ?? rules.find(matches);
	}
	project(taskId) {
		const row = this.db.prepare("SELECT project_id FROM tasks WHERE id = ?").get(taskId);
		return row?.project_id && row.project_id !== "no-project" ? row.project_id : void 0;
	}
	key(provider, action, scope, project) {
		if (scope === "project" && !project) throw new Error("Choose a project to save a project approval.");
		return `permission-approval:v1:${JSON.stringify([
			provider,
			action,
			scope,
			scope === "project" ? project : null
		])}`;
	}
	remember(provider, action, scope, project, metadata) {
		const id = this.key(provider, metadata?.builtin ? `builtin:${metadata.builtin}` : metadata?.pattern ? permissionKey("command-prefix", metadata.pattern) : action, scope, project);
		this.db.prepare("INSERT OR REPLACE INTO app_state (key, value) VALUES (?, ?)").run(id, JSON.stringify({
			createdAt: Date.now(),
			...metadata
		}));
		return id;
	}
	/**
	* Always allow an outward action's exact destination: its kind, where it goes and every recipient. Saved with the
	* other approvals, so Settings lists it and Remove takes it back, and it applies whichever provider runs the thread.
	*/
	rememberDestination(provider, destinationKey, label) {
		return this.remember(provider, destinationAction(destinationKey), "user", void 0, {
			label,
			destination: true
		});
	}
	/** The saved rule that always allows this exact destination, if any. */
	destinationRule(destinationKey) {
		const action = destinationAction(destinationKey);
		return this.list().find((rule) => {
			if (!rule.destination) return false;
			try {
				return JSON.parse(rule.id.slice(23))[1] === action;
			} catch {
				return false;
			}
		});
	}
	match(provider, action, project) {
		for (const scope of ["project", "user"]) {
			if (scope === "project" && !project) continue;
			if (this.db.prepare("SELECT 1 FROM app_state WHERE key = ?").get(this.key(provider, action, scope, project))) return scope;
		}
	}
	forget(provider, action, scope, project) {
		this.db.prepare("DELETE FROM app_state WHERE key = ?").run(this.key(provider, action, scope, project));
	}
};
// src/agent/elicitation.ts
var object = (value) => {
	if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Expected a form object.");
	return value;
};
function elicitationRequest(requestId, input) {
	const p = object(input);
	if (typeof p.serverName !== "string" || typeof p.message !== "string") throw new Error("Missing server name or request message.");
	if (p.mode === "url") {
		if (typeof p.url !== "string" || typeof p.elicitationId !== "string") throw new Error("Missing link request details.");
		const url = new URL(p.url);
		if (!["https:", "http:"].includes(url.protocol)) throw new Error("This request uses an unsupported link protocol.");
		return {
			requestId,
			serverName: p.serverName,
			message: p.message,
			mode: "url",
			url: url.href,
			fields: []
		};
	}
	if (p.mode !== void 0 && ![
		"form",
		"openai/form",
		"openaiForm"
	].includes(String(p.mode))) throw new Error("This request uses an unsupported input mode.");
	const raw = object(p.requestedSchema);
	if (Object.keys(raw).some((key) => ![
		"$schema",
		"type",
		"properties",
		"required"
	].includes(key))) throw new Error("This request uses unsupported form constraints.");
	const parsed = ElicitRequestFormParamsSchema.parse({
		mode: "form",
		message: p.message,
		requestedSchema: raw
	}).requestedSchema;
	const properties = object(raw.properties);
	if (Object.keys(properties).length > 100) throw new Error("This form has too many fields.");
	if (parsed.required?.some((key) => !Object.hasOwn(properties, key))) throw new Error("The form requires an unknown field.");
	const fields = Object.entries(properties).map(([id, value]) => {
		const original = object(value);
		const field = object(parsed.properties[id]);
		if (Object.keys(original).some((key) => !Object.hasOwn(field, key))) throw new Error(`Unsupported constraints for ${id}.`);
		const originalChoices = field.type === "array" ? object(original.items) : original;
		const alternatives = originalChoices.oneOf ?? originalChoices.anyOf;
		if (Array.isArray(alternatives) && alternatives.some((entry) => Object.keys(object(entry)).some((key) => ![
			"const",
			"title",
			"description"
		].includes(key)))) throw new Error(`Unsupported choices for ${id}.`);
		const enumSource = field.type === "array" ? object(field.items) : field;
		const options = Array.isArray(enumSource.enum) ? enumSource.enum.map((value, index) => ({
			value: String(value),
			label: Array.isArray(enumSource.enumNames) ? String(enumSource.enumNames[index] ?? value) : String(value)
		})) : Array.isArray(enumSource.oneOf ?? enumSource.anyOf) ? (enumSource.oneOf ?? enumSource.anyOf).map((value) => {
			const entry = object(value);
			return {
				value: String(entry.const),
				label: String(entry.title ?? entry.const)
			};
		}) : [];
		if (field.type === "array" && !options.length) throw new Error("Only arrays of predefined choices are supported.");
		if (original.items && Object.keys(object(original.items)).some((key) => !Object.hasOwn(object(field.items), key))) throw new Error(`Unsupported choices for ${id}.`);
		return {
			id,
			label: typeof field.title === "string" ? field.title : id,
			description: typeof field.description === "string" ? field.description : void 0,
			type: field.type,
			required: parsed.required?.includes(id) ?? false,
			options,
			...field.default !== void 0 ? { defaultValue: field.type === "array" ? JSON.stringify(field.default) : String(field.default) } : {}
		};
	});
	const schema = {
		type: "object",
		properties: parsed.properties,
		required: parsed.required ?? [],
		additionalProperties: false
	};
	new AjvJsonSchemaValidator().getValidator(schema);
	return {
		requestId,
		serverName: p.serverName,
		message: p.message,
		mode: "form",
		fields,
		schema
	};
}
function elicitationContent(request, answers) {
	if (request.mode === "url") return null;
	const content = Object.create(null);
	if (Object.keys(answers).some((key) => !request.fields.some((field) => field.id === key))) throw new Error("The answer contains an unknown field.");
	for (const field of request.fields) {
		if (field.required && !Object.hasOwn(answers, field.id)) throw new Error(`Enter a value for ${field.label}.`);
		const text = answers[field.id] ?? "";
		if (!text.length && !field.required) continue;
		if (field.type === "boolean") {
			if (!["true", "false"].includes(text)) throw new Error(`Choose Yes or No for ${field.label}.`);
			content[field.id] = text === "true";
		} else if (field.type === "number" || field.type === "integer") {
			if (!text.trim() || !Number.isFinite(Number(text))) throw new Error(`Enter a valid number for ${field.label}.`);
			content[field.id] = Number(text);
		} else if (field.type === "array") try {
			const value = JSON.parse(text || "[]");
			if (!Array.isArray(value) || value.some((entry) => typeof entry !== "string")) throw new Error();
			content[field.id] = value;
		} catch {
			throw new Error(`Select valid choices for ${field.label}.`);
		}
		else content[field.id] = text;
	}
	const result = new AjvJsonSchemaValidator().getValidator(request.schema)(content);
	if (!result.valid) {
		const explanation = result.errorMessage.replace(/data\/([^\s,]+)/g, (_match, path) => {
			const key = path.split("/")[0].replace(/~1/g, "/").replace(/~0/g, "~");
			return request.fields.find((field) => field.id === key)?.label ?? key;
		});
		throw new Error(`Check the form: ${explanation}`);
	}
	return content;
}
export { goalTurnLimit as A, TASK_SIZE_LABELS as B, urgentEnough as C, MEMORY_KINDS as D, MEMORY_IMPORT_TOOLS as E, branchForTitle as F, providerAllowed as H, validBranchName as I, validBranchPrefix as L, DEFAULT_ADVISOR_PREFERENCES as M, DEFAULT_FALLBACK_PREFERENCES as N, DEFAULT_INTELLIGENCE_PREFERENCES as O, DEFAULT_PULL_REQUEST_REVIEW_PREFERENCES as P, DEFAULT_STARTED_THREAD_RULES as R, secondTryPlace as S, DEFAULT_MEMORY_PREFERENCES as T, startedThreadRules as U, allowedProviders as V, SECOND_TRY_MS as _, commandPatterns as a, quietUntil as b, GLOBAL_PAGES as c, SIDEBAR_WIDTH_RANGE as d, DEFAULT_NOTIFICATION_PREFERENCES as f, REACH_ME_ON as g, NOTICE_KINDS as h, permissionKey as i, wantsNativeGoal as j, DEFAULT_GOAL_PREFERENCES as k, DEFAULT_APP_PREFERENCES as l, MERGE_MS as m, elicitationRequest as n, matchesCommand as o, DEFAULT_QUIET_UNTIL_NEEDED as p, PermissionApprovals as r, NO_PROJECT as s, elicitationContent as t, DEFAULT_TEST_DEVICE_PREFERENCES as u, mergedNoticeText as v, withThreadNotices as w, reachChannel as x, noticePlace as y, PROVIDER_SWITCH_LABELS as z };
