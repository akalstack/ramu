import { B as parseListen, F as runtimeVersion, H as candidateUrls, V as DEFAULT_NETWORK_PORT, W as parsePublicUrl, Xa as AGENT_PROVIDERS, Y as runtimeInvoke, f as isDevicePermission, gt as encodePairLink, jt as recommendRoutes, k as developmentCheckout, l as PERMISSION_LABEL, n as PAIRING_TTL_MS, r as isHostAccess, s as DEVICE_PERMISSIONS, t as DeviceStore, v as mcpLogins, vt as parseRemoteUrl, z as loadConfig } from "./devices-DUxazg-f.js";
import { spawnSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { defineCommand, renderUsage, runMain } from "citty";
import { confirm, isCancel, password, spinner } from "@clack/prompts";
import { createInterface } from "node:readline/promises";
// src/cli/shared.ts
/** The flags any command accepts, wherever they appear; they choose the profile and how a started server listens. */
var GLOBAL_ARGS = {
	"data-dir": {
		type: "string",
		valueHint: "dir",
		description: "Profile directory (default: the desktop app's, so both share threads and settings)"
	},
	listen: {
		type: "string",
		valueHint: "[host:]port",
		description: "Also accept authenticated network clients (a bare port binds 127.0.0.1)"
	},
	"private-network": {
		type: "boolean",
		description: "Permit a non-loopback --listen address without TLS when every device that can reach it is on a network you trust (a VPN or a LAN)"
	},
	discoverable: {
		type: "boolean",
		description: "With --listen: let devices on the same network see this host's name and find it when pairing"
	},
	"tls-cert": {
		type: "string",
		valueHint: "file",
		description: "Serve the network listener over HTTPS"
	},
	"tls-key": {
		type: "string",
		valueHint: "file",
		description: "The key for --tls-cert"
	},
	"public-url": {
		type: "string",
		valueHint: "https://…",
		description: "The address of your own tunnel to this host (cloudflared, Tailscale Funnel, ngrok)"
	},
	worktrees: {
		type: "string",
		valueHint: "dir",
		description: "Where isolated workspaces are created (default: ~/.ramu/worktrees)"
	}
};
/** The global flags this run was given, set once before the command runs. */
var globals = {};
/**
* Takes the global flags out of the command line, so they work before or after the command's name, as `--name value`
* or `--name=value`. What is left goes to the command.
*/
function splitGlobalFlags(argv) {
	const globals = {};
	const rest = [];
	for (let i = 0; i < argv.length; i++) {
		const arg = argv[i];
		if (arg === "--") {
			rest.push(...argv.slice(i));
			break;
		}
		const [flag, inline] = splitFlag(arg);
		const def = flag ? GLOBAL_ARGS[flag] : void 0;
		if (!def) {
			rest.push(arg);
			continue;
		}
		const name = flag;
		if (def.type === "boolean") {
			if (inline !== void 0) throw new CliUsageError(`--${name} takes no value`);
			globals[name] = true;
			continue;
		}
		const value = inline ?? argv[++i];
		if (value === void 0 || inline === void 0 && value.startsWith("--")) throw new CliUsageError(`--${name} needs a value`);
		globals[name] = value;
	}
	return {
		globals,
		rest
	};
}
/** `--name=value` → ['name', 'value']; `--name` → ['name', undefined]; anything else → [null, undefined]. */
function splitFlag(arg) {
	if (!arg.startsWith("--") || arg === "--") return [null, void 0];
	const equals = arg.indexOf("=");
	return equals === -1 ? [arg.slice(2), void 0] : [arg.slice(2, equals), arg.slice(equals + 1)];
}
/** A mistake in how a command was typed; reported with a pointer to that command's help. */
var CliUsageError = class extends Error {};
function fail(message) {
	console.error(`ramu: ${message}`);
	process.exit(1);
}
/**
* Wraps a command that runs, so a flag it does not know or a word too many is an error instead of being read as
* something else. `variadic` lets the last positional take the rest of the words, such as a prompt.
*/
function leaf(path, def) {
	const { variadic, run, ...rest } = def;
	return {
		...rest,
		run: (context) => {
			const problem = checkArgs(context.rawArgs, def.args ?? {}, variadic ?? false);
			if (problem) fail(`${problem}. Run ramu ${path} --help.`);
			return run(context);
		}
	};
}
/** The first thing wrong with how a command was typed, or null. */
function checkArgs(rawArgs, args, variadic) {
	const known = /* @__PURE__ */ new Map();
	for (const [name, def] of Object.entries(args)) {
		if (def.type === "positional") continue;
		known.set(name, def);
		for (const alias of "alias" in def ? [def.alias ?? []].flat() : []) known.set(alias, def);
	}
	const positionals = Object.values(args).filter((def) => def.type === "positional").length;
	const words = [];
	for (let i = 0; i < rawArgs.length; i++) {
		const arg = rawArgs[i];
		if (arg === "--") {
			words.push(...rawArgs.slice(i + 1));
			break;
		}
		if (arg.startsWith("-") && arg.length > 1 && !/^-\d/.test(arg)) {
			const [flag, inline] = arg.startsWith("--") ? splitFlag(arg) : [arg.slice(1), void 0];
			const def = known.get(flag);
			if (!def) {
				if (flag.startsWith("no-") && known.get(flag.slice(3))?.type === "boolean") continue;
				return `unknown option ${arg.split("=")[0]}`;
			}
			if (def.type !== "boolean" && inline === void 0) {
				const value = rawArgs[i + 1];
				if (value === void 0 || value.startsWith("--")) return `${arg} needs a value`;
				i++;
			}
			continue;
		}
		words.push(arg);
	}
	if (!variadic && words.length > positionals) return `unexpected argument "${words[positionals]}"`;
	return null;
}
var loaded;
/** The profile's paths, read once the global flags have set their environment variables. */
function config() {
	if (!loaded) try {
		loaded = loadConfig(process.env, developmentCheckout(process.argv[1] ?? "") !== null);
	} catch (error) {
		fail(error.message);
	}
	return loaded;
}
/** Run through the desktop app's own runtime (the `ramu` it puts on the PATH) rather than an npm install. */
var fromApp = () => process.env.RAMU_TERMINAL_COMMAND === "1";
function notRunningMessage() {
	return fromApp() ? "Ramu is not running. Open the Ramu app, or run ramu serve." : "Ramu is not running. Start it with ramu up or ramu serve.";
}
/** True when the call failed because no server listens on this profile's socket. */
function isNotRunning(error) {
	return /ENOENT|ECONNREFUSED|ENOTSOCK/.test(String(error?.code));
}
/** Calls the running server; a server that is not running, or an error it returns, ends the command with its message. */
function invoke(method, args = []) {
	return runtimeInvoke(config().socketPath, method, args).catch((error) => fail(isNotRunning(error) ? notRunningMessage() : error instanceof Error ? error.message : String(error)));
}
/** The same call for a method whose result type the caller names. */
function call(method, args = []) {
	return invoke(method, args);
}
/** Calls the running server, or gives null when it is not running or refuses, for commands that also work offline. */
function tryInvoke(method, args = []) {
	return runtimeInvoke(config().socketPath, method, args).catch(() => null);
}
function sleep(ms) {
	return new Promise((resolve) => setTimeout(resolve, ms));
}
/** Prints JSON with --json, or the lines otherwise. */
function output(json, value, lines) {
	if (json) console.log(JSON.stringify(value, null, 2));
	else lines();
}
var interactive = () => Boolean(process.stdin.isTTY && process.stdout.isTTY);
// src/cli/account.ts
var login = leaf("account login", {
	meta: {
		name: "login",
		description: "Sign in with a code confirmed in any browser"
	},
	run: async () => {
		const started = await call("account.signIn");
		console.log(`Open ${started.verificationUri} on any device, sign in, and check the code ${started.userCode}.`);
		const progress = interactive() ? spinner() : null;
		progress?.start("Waiting for the sign-in");
		for (;;) {
			await sleep(3e3);
			const status = await call("account.status");
			if (status.signedIn) {
				progress?.stop(`Signed in as ${status.user?.email}.`);
				if (!progress) console.log(`Signed in as ${status.user?.email}.`);
				return;
			}
			if (!status.pendingSignIn) {
				progress?.error("The sign-in expired or was denied.");
				fail("The sign-in expired or was denied. Run ramu account login again.");
			}
		}
	}
});
var logout = leaf("account logout", {
	meta: {
		name: "logout",
		description: "Sign this host out"
	},
	run: async () => {
		await call("account.signOut");
		console.log("Signed out. This host’s copy of the backup key is gone; your other devices keep theirs.");
	}
});
var status$1 = leaf("account status", {
	meta: {
		name: "status",
		description: "Who is signed in, and backups (the default)"
	},
	args: { json: {
		type: "boolean",
		description: "Print JSON"
	} },
	run: async ({ args }) => {
		const current = await call("account.status");
		if (args.json) {
			console.log(JSON.stringify(current, null, 2));
			return;
		}
		console.log(current.signedIn ? `Signed in as ${current.user?.email}` : "Not signed in (ramu account login)");
		const backup = current.backup;
		const where = [backup.account ? "Ramu account" : null, backup.github ? "your GitHub" : null].filter(Boolean);
		console.log(`Backup: ${where.join(" and ") || "off"}${backup.lastBackupAt ? `, last ${new Date(backup.lastBackupAt).toLocaleString()}` : ""}${backup.error ? ` (${backup.error})` : ""}`);
		console.log(`Listed in Your hosts: ${current.listed ? "yes" : "no"}`);
	}
});
var accountCommand = defineCommand({
	meta: {
		name: "account",
		description: "Sign this host in to the optional Ramu account"
	},
	default: "status",
	subCommands: {
		login,
		logout,
		status: status$1
	}
});
// src/cli/browser.ts
var status = leaf("browser status", {
	meta: {
		name: "status",
		description: "Show the host browser (the default)"
	},
	run: async () => console.log(JSON.stringify(await invoke("hostBrowser.status"), null, 2))
});
var setup = leaf("browser setup", {
	meta: {
		name: "setup",
		description: "Provision sandboxed Chromium on this host"
	},
	run: async () => {
		console.log("Setting up sandboxed Chromium on this host. A compatible runtime is downloaded if needed.");
		await invoke("hostBrowser.setup");
		console.log("Host browser ready. No website was opened. Use ramu browser grant <device> <thread> for remote viewing.");
	}
});
var stop = leaf("browser stop", {
	meta: {
		name: "stop",
		description: "Stop the host browser and revoke device grants"
	},
	run: async () => {
		await invoke("hostBrowser.stop");
		console.log("Host browser stopped; device grants revoked. The next tab starts it again.");
	}
});
var threads = leaf("browser threads", {
	meta: {
		name: "threads",
		description: "List thread IDs, for grant and revoke"
	},
	run: async () => {
		for (const task of await invoke("tasks.list")) console.log(`${task.id}  ${task.title}`);
	}
});
var grants = leaf("browser grants", {
	meta: {
		name: "grants",
		description: "List current browser device grants"
	},
	run: async () => console.log(JSON.stringify(await invoke("hostBrowser.grants"), null, 2))
});
var target = {
	device: {
		type: "positional",
		required: true,
		description: "A paired device ID from ramu devices"
	},
	thread: {
		type: "positional",
		required: true,
		description: "A thread ID from ramu browser threads"
	}
};
var grant = leaf("browser grant", {
	meta: {
		name: "grant",
		description: "Grant a paired owner device one hour of browser viewing and control for one thread"
	},
	args: target,
	run: async ({ args }) => {
		await invoke("hostBrowser.grant", [args.device, args.thread]);
		console.log("Browser access granted for one hour to this device/thread only.");
	}
});
var revoke$1 = leaf("browser revoke", {
	meta: {
		name: "revoke",
		description: "Revoke that device/thread grant and pause its control"
	},
	args: target,
	run: async ({ args }) => {
		await invoke("hostBrowser.revoke", [args.device, args.thread]);
		console.log("Browser access revoked.");
	}
});
var browserCommand = defineCommand({
	meta: {
		name: "browser",
		description: "The host browser on this computer"
	},
	default: "status",
	subCommands: {
		status,
		setup,
		stop,
		threads,
		grants,
		grant,
		revoke: revoke$1
	}
});
// src/cli/devices.ts
var store = () => new DeviceStore(config().devicesPath, config().deviceLifetimeMs);
function attempt(work) {
	try {
		return work();
	} catch (error) {
		fail(error.message);
	}
}
var list$1 = leaf("devices list", {
	meta: {
		name: "list",
		description: "List paired devices (the default)"
	},
	run: async () => {
		const devices = store().list();
		if (!devices.length) console.log("No paired devices. Run ramu pair.");
		const ago = (time) => time ? new Date(time).toLocaleString() : "never";
		for (const device of devices) {
			console.log(`${device.id}  ${device.name.padEnd(24)}  paired ${ago(device.createdAt)}  last seen ${ago(device.lastSeenAt)}  ${device.role}  expires ${ago(device.expiresAt)}`);
			if (device.kind === "host") console.log(`          a paired host: starts and follows threads only, at most ${device.maxAccess ?? "edits"} access`);
			else if (device.role !== "viewer") {
				const held = store().permissionsOf(device.id);
				const granted = DEVICE_PERMISSIONS.filter((permission) => held[permission]);
				console.log(`          can use: ${granted.length ? granted.join(", ") : "nothing beyond threads and files"}`);
			}
		}
		const status = await tryInvoke("network.status");
		for (const request of status?.permissionRequests ?? []) console.log(`\n${request.deviceName} (${request.deviceId}) asks for ${request.permission}. Allow it with: ramu devices allow ${request.deviceId} ${request.permission}`);
	}
});
var revoke = leaf("devices revoke", {
	meta: {
		name: "revoke",
		description: "Revoke one paired device, or all of them"
	},
	args: { id: {
		type: "positional",
		required: true,
		valueHint: "id|all",
		description: "A device ID from ramu devices, or all"
	} },
	run: ({ args }) => {
		const revoked = attempt(() => store().revoke(args.id));
		if (!revoked.length) fail(`No paired device matches "${args.id}". Run ramu devices.`);
		for (const device of revoked) console.log(`Revoked ${device.id}  ${device.name}`);
	}
});
var SETTING = {
	allow: "allowed",
	ask: "ask",
	block: "blocked"
};
var SAID = {
	allowed: "allowed",
	blocked: "blocked, requests are declined",
	ask: "ask first"
};
function permissionCommand(action, description) {
	return leaf(`devices ${action}`, {
		meta: {
			name: action,
			description
		},
		args: {
			id: {
				type: "positional",
				required: true,
				description: "A device ID from ramu devices"
			},
			permission: {
				type: "positional",
				required: true,
				valueHint: DEVICE_PERMISSIONS.join("|"),
				description: "What it may use"
			}
		},
		run: async ({ args }) => {
			const permission = args.permission;
			if (!isDevicePermission(permission)) fail(`Permission must be one of ${DEVICE_PERMISSIONS.join(", ")}.`);
			const setting = SETTING[action];
			if (!await tryInvoke("network.setDevicePermission", [
				args.id,
				permission,
				setting
			])) attempt(() => store().setState(args.id, permission, setting));
			console.log(`${PERMISSION_LABEL[permission]} for ${args.id}: ${SAID[setting]}.`);
		}
	});
}
var access = leaf("devices access", {
	meta: {
		name: "access",
		description: "The most access threads a paired host starts here may have (default edits)"
	},
	args: {
		id: {
			type: "positional",
			required: true,
			description: "A paired host ID from ramu devices"
		},
		access: {
			type: "positional",
			required: true,
			valueHint: "edits|auto|full",
			description: "edits, auto or full"
		}
	},
	run: async ({ args }) => {
		const level = args.access;
		if (!isHostAccess(level)) fail("Access must be edits, auto or full.");
		if (!await tryInvoke("network.setHostAccess", [args.id, level])) attempt(() => store().setMaxAccess(args.id, level));
		console.log(`Threads ${args.id} starts here get at most ${level} access.`);
		if (level !== "edits") console.log("Warning: that host's agent writes what these threads do. If it is compromised, it can run commands here without asking you.");
	}
});
var offers = leaf("devices offers", {
	meta: {
		name: "offers",
		description: "List unused pairing offers (never their codes)"
	},
	run: () => {
		const open = store().offers();
		if (!open.length) console.log("No unused pairing offers.");
		for (const offer of open) console.log(`${offer.id}  ${offer.role.padEnd(6)}  expires ${new Date(offer.expiresAt).toLocaleString()}`);
	}
});
var cancel = leaf("devices cancel", {
	meta: {
		name: "cancel",
		description: "Withdraw an unused pairing offer"
	},
	args: { offer: {
		type: "positional",
		required: true,
		description: "An offer ID from ramu devices offers"
	} },
	run: ({ args }) => {
		if (!store().cancelOffer(args.offer)) fail(`No unused pairing offer "${args.offer}". Run ramu devices offers.`);
		console.log(`Cancelled offer ${args.offer}`);
	}
});
var devicesCommand = defineCommand({
	meta: {
		name: "devices",
		description: "Paired devices and what each may use"
	},
	default: "list",
	subCommands: {
		list: list$1,
		revoke,
		allow: permissionCommand("allow", "Let a device use computer, browser, terminal, settings or agents"),
		ask: permissionCommand("ask", "Take a permission away; the device can ask for it again"),
		block: permissionCommand("block", "Take it away and decline that device's requests for it"),
		access,
		offers,
		cancel
	}
});
// src/cli/hosts.ts
var hosts = () => call("network.agentHosts");
var list = leaf("hosts list", {
	meta: {
		name: "list",
		description: "List other hosts this host's agents may start threads on (the default)"
	},
	run: async () => {
		const added = await hosts();
		if (!added.length) console.log("No hosts added. Run ramu pair on the other host, then ramu hosts add <address> <code>.");
		for (const host of added) console.log(`${host.id.slice(0, 8)}  ${host.name.padEnd(20)}  ${host.address}  device ${host.deviceId} there`);
	}
});
var add = leaf("hosts add", {
	meta: {
		name: "add",
		description: "Add one, with a code from ramu pair there; it may only start and follow threads"
	},
	args: {
		address: {
			type: "positional",
			required: true,
			description: "Its address, such as https://host.example or http://100.64.0.2:7788"
		},
		code: {
			type: "positional",
			required: true,
			description: "A pairing code from ramu pair on that host"
		},
		name: {
			type: "string",
			description: "What to call it here"
		}
	},
	run: async ({ args }) => {
		const before = new Set((await hosts()).map((host) => host.id));
		const after = await call("network.addAgentHost", [
			args.address,
			args.code,
			args.name
		]);
		const added = after.find((host) => !before.has(host.id)) ?? after.at(-1);
		if (!added) fail("The host was not added. Check the address and code, then try again.");
		console.log(`Added ${added.name}. Agents here can now start threads there with host "${added.name}".`);
	}
});
var forget = leaf("hosts forget", {
	meta: {
		name: "forget",
		description: "Stop using a host here (revoke it on that host to end it there too)"
	},
	args: { host: {
		type: "positional",
		required: true,
		valueHint: "id|name",
		description: "Its ID (or the first 8 characters) or name"
	} },
	run: async ({ args }) => {
		const named = args.host;
		const host = (await hosts()).find((entry) => entry.id === named || entry.name === named || named.length >= 8 && entry.id.startsWith(named));
		if (!host) fail(`No added host matches "${named}". Run ramu hosts.`);
		await call("network.forgetAgentHost", [host.id]);
		console.log(`Forgot ${host.name}. Revoke ${host.deviceId} on that host to end the pairing there too.`);
	}
});
var hostsCommand = defineCommand({
	meta: {
		name: "hosts",
		description: "Other hosts this host's agents may start threads on"
	},
	default: "list",
	subCommands: {
		list,
		add,
		forget
	}
});
var pairCommand = leaf("pair", {
	meta: {
		name: "pair",
		description: "Create a one-time code and link to pair another device (valid 10 minutes, works once)"
	},
	args: {
		url: {
			type: "string",
			valueHint: "address",
			description: "The address the other device should use"
		},
		role: {
			type: "enum",
			options: ["owner", "viewer"],
			default: "owner",
			description: "owner has full control; viewer only watches",
			type: "enum"
		},
		json: {
			type: "boolean",
			description: "Print { offerId, code, expiresAt, urls, links, listening }"
		},
		approve: {
			type: "string",
			valueHint: "request",
			description: "Allow a nearby device's request"
		},
		deny: {
			type: "string",
			valueHint: "request",
			description: "Decline a nearby device's request"
		}
	},
	run: async ({ args }) => {
		if (args.approve && args.deny) fail("Use --approve or --deny, not both.");
		if (args.approve) {
			await invoke("network.approveRequest", [args.approve, args.role]);
			console.log(args.role === "viewer" ? "Paired, view only." : "Paired, with full access.");
			return;
		}
		if (args.deny) {
			await invoke("network.denyRequest", [args.deny]);
			console.log("Declined.");
			return;
		}
		const urls = args.url ? [{
			url: parseUrl(args.url),
			note: ""
		}] : await reachableUrls();
		const running = await tryInvoke("network.pair", [args.role]);
		const { code, offerId } = running ?? new DeviceStore(config().devicesPath, config().deviceLifetimeMs).createCode(Date.now(), args.role);
		const expiresAt = running?.expiresAt ?? Date.now() + 6e5;
		const links = urls.map(({ url }) => encodePairLink({
			url,
			code,
			expiresAt
		}));
		if (args.json) {
			const status = await tryInvoke("background.status");
			console.log(JSON.stringify({
				offerId,
				code,
				expiresAt,
				urls: urls.map(({ url }) => url),
				links,
				listening: status?.listening ?? null
			}));
			return;
		}
		console.log(`Pairing code  ${code}   (works once, expires in ${Math.round(PAIRING_TTL_MS / 6e4)} minutes)\n`);
		console.log(`The other device must reach this host at${urls.length > 1 ? " one of" : ""}:`);
		for (const { url, note } of urls) console.log(`  ${url}${note}`);
		console.log(`\nOr open this link on a device that has Ramu:\n  ${links[0]}`);
		console.log(`\nOn that device, send the code to <address>/pair, which returns its own token:\n  curl -s -X POST <address>/pair -H 'Content-Type: application/json' -d '{"code":"${code}","name":"My laptop"}'`);
		if (running && interactive()) await answerNearby(offerId, args.role);
	}
});
function parseUrl(given) {
	try {
		return parseRemoteUrl(given);
	} catch (error) {
		fail(error.message);
	}
}
/** The addresses another device can use for this host: its tunnel first, then each network interface it listens on. */
async function reachableUrls() {
	const status = await tryInvoke("background.status");
	if (!status) fail("Ramu is not running. Start it with ramu up, or pass --url <address> if it is on another host.");
	const network = await tryInvoke("network.status");
	if (!status.listening && !network?.reachable) fail("Nothing can reach this host from another device yet. Run ramu up, or pass --url <address>.");
	let urls = [];
	if (status.listening) {
		const split = status.listening.lastIndexOf(":");
		urls = candidateUrls(status.listening.slice(0, split), Number(status.listening.slice(split + 1)), Boolean(status.tls)).map((candidate) => ({
			url: candidate.url,
			note: `  (${candidate.interface})`
		}));
	}
	const tunnel = network?.publicAddress?.url;
	if (tunnel) urls = [{
		url: tunnel,
		note: "  (tunnel)"
	}, ...urls];
	if (!urls.length) fail("No network address found for this host. Pass --url <address>.");
	return urls;
}
/**
* Nearby devices that chose this host ask here; each shows a six-digit number, and only a matching one is allowed.
* Ends when the offer is used or expires. Ctrl-C leaves the code valid until it expires.
*/
async function answerNearby(offerId, as) {
	console.log("\nOr choose this host under Nearby hosts on the other device. Waiting for it… (Ctrl-C to stop)");
	const answered = /* @__PURE__ */ new Set();
	for (;;) {
		const offer = await invoke("network.offer", [offerId]);
		if (offer.state === "redeemed") {
			console.log(`Paired ${offer.device?.name ?? "the device"}.`);
			return;
		}
		if (offer.state !== "pending") {
			console.log("The pairing code expired. Run ramu pair again.");
			return;
		}
		const request = (await invoke("network.status")).requests?.find((entry) => !answered.has(entry.id));
		if (!request) {
			await sleep(1e3);
			continue;
		}
		answered.add(request.id);
		const allow = await confirm({
			message: `${request.name || "A device"} (${request.address}) wants to pair and shows ${request.code}. Allow?`,
			initialValue: false
		});
		if (isCancel(allow)) process.exit(130);
		if (allow) await runtimeInvoke(config().socketPath, "network.approveRequest", [request.id, as]).catch((error) => console.log(error instanceof Error ? error.message : String(error)));
		else await runtimeInvoke(config().socketPath, "network.denyRequest", [request.id]).catch(() => {});
	}
}
// src/cli/server.ts
var serveCommand = leaf("serve", {
	meta: {
		name: "serve",
		alias: "start",
		description: "Run the server in the foreground (the default command)"
	},
	run: async () => {
		await import("./index.js");
	}
});
/** What `status` and `up` print about how other devices reach this host. */
function reachLines(network) {
	return network.enabled ? [`network  ${network.listening ? "listening" : "starting"} on ${network.host}:${network.port}`] : [];
}
var statusCommand$1 = leaf("status", {
	meta: {
		name: "status",
		description: "Show whether a server is running for this data directory"
	},
	args: { json: {
		type: "boolean",
		description: "Print { running, pid, version, listening }"
	} },
	run: async ({ args }) => {
		const status = await runtimeInvoke(config().socketPath, "background.status").catch(() => null);
		if (!status) {
			console.log(args.json ? JSON.stringify({ running: false }) : "not running");
			process.exit(3);
		}
		if (args.json) {
			console.log(JSON.stringify({
				running: true,
				pid: status.pid,
				version: status.version ?? null,
				listening: status.listening ?? null
			}));
			return;
		}
		console.log(`running  pid ${status.pid}  version ${status.version ?? "unknown"}  protocol ${status.protocol ?? 1}${status.listening ? `  listening ${status.listening}` : ""}`);
		const network = await tryInvoke("network.status");
		if (network) for (const line of reachLines(network)) console.log(line);
	}
});
function control(action, description) {
	return leaf(action, {
		meta: {
			name: action,
			description
		},
		run: async () => {
			try {
				await runtimeInvoke(config().socketPath, `background.${action}`);
			} catch {
				console.error(`ramu: ${notRunningMessage()}`);
				process.exit(3);
			}
			console.log(action === "stop" ? "stopping" : "restarting");
		}
	});
}
var stopCommand = control("stop", "Stop the running server (unfinished threads are not resumed on next start)");
var restartCommand = control("restart", "Restart the running server (unfinished threads resume)");
// src/cli/thread.ts
var json = {
	type: "boolean",
	description: "Print JSON"
};
var start = leaf("thread start", {
	meta: {
		name: "start",
		description: "Start a thread here, labelled Started from a terminal"
	},
	args: {
		project: {
			type: "string",
			required: true,
			valueHint: "name",
			description: "The project to start it in"
		},
		access: {
			type: "enum",
			options: [
				"edits",
				"auto",
				"full"
			],
			description: "edits, auto or full (default: this host's Default access, Full access unless changed)"
		},
		title: {
			type: "string",
			valueHint: "t",
			description: "Its title (default: from the prompt)"
		},
		as: {
			type: "string",
			valueHint: "name",
			description: "Who started it, shown on the thread"
		},
		json,
		prompt: {
			type: "positional",
			required: true,
			valueHint: "prompt…",
			description: "What to ask; the rest of the words"
		}
	},
	variadic: true,
	run: async ({ args }) => {
		const prompt = args._.join(" ").trim();
		if (!prompt) fail("Say what to ask: ramu thread start --project <name> <prompt>.");
		const started = await call("terminalThreads.start", [{
			prompt,
			project: args.project,
			...args.title ? { title: args.title } : {},
			...args.as ? { as: args.as } : {},
			...args.access ? { access: args.access } : {}
		}]);
		if (started.error) fail(started.error);
		output(args.json, started, () => console.log(`${started.taskId}  ${started.title}`));
	}
});
var message = leaf("thread message", {
	meta: {
		name: "message",
		description: "Queue a message for a thread a terminal started"
	},
	args: {
		id: {
			type: "positional",
			required: true,
			description: "The thread ID"
		},
		text: {
			type: "positional",
			required: true,
			valueHint: "text…",
			description: "The message; the rest of the words"
		},
		json
	},
	variadic: true,
	run: async ({ args }) => {
		const text = args._.slice(1).join(" ").trim();
		if (!text) fail("Usage: ramu thread message <id> <text>");
		output(args.json, await call("terminalThreads.message", [args.id, text]), () => console.log("queued"));
	}
});
var settled = (state) => ![
	"running",
	"starting",
	"needs-input",
	"not started"
].includes(state);
function statusCommand(name) {
	return leaf(`thread ${name}`, {
		meta: {
			name,
			description: name === "list" ? "Threads terminals started here (the default)" : "Threads terminals started here, or one of them; --wait blocks until it settles"
		},
		args: {
			...name === "status" ? {
				id: {
					type: "positional",
					required: false,
					description: "One thread ID"
				},
				wait: {
					type: "boolean",
					description: "With an ID: wait until that thread settles"
				}
			} : {},
			json
		},
		run: async ({ args }) => {
			const id = typeof args.id === "string" ? args.id : void 0;
			if (args.wait && !id) fail("--wait needs a thread ID: ramu thread status <id> --wait.");
			let rows = await call("terminalThreads.status", [id ?? null]);
			if (id && !rows[0]) fail(`No thread a terminal started matches "${id}".`);
			while (args.wait && rows[0] && !settled(rows[0].state)) {
				await sleep(2e3);
				rows = await call("terminalThreads.status", [id]);
			}
			output(args.json, id ? rows[0] : rows, () => {
				if (!rows.length) console.log("No threads started from a terminal here. Run ramu thread start --project <name> <prompt>.");
				for (const row of rows) console.log(`${row.threadId}  ${row.state.padEnd(12)}  ${row.title}${row.error ? `  (${row.error})` : ""}`);
				if (id && rows[0]?.latest) console.log(`\n${rows[0].latest}`);
			});
		}
	});
}
var threadCommand = defineCommand({
	meta: {
		name: "thread",
		description: "Start and follow threads from a terminal"
	},
	default: "list",
	subCommands: {
		start,
		message,
		status: statusCommand("status"),
		list: statusCommand("list")
	}
});
// src/toolsCli.ts
var KIND = {
	skill: "skill",
	mcp: "MCP server"
};
var describe = (entry) => entry.state === "remove" ? `removed on ${entry.from}: ramu tools remove ${entry.tool.name}` : `from ${entry.from}${entry.state === "update" ? ", another version than here" : ""}${entry.state === "connect-here" && entry.tool.kind === "mcp" && entry.tool.transport.type === "stdio" ? `, needs ${entry.tool.transport.command} here` : ""}: ramu tools install ${entry.tool.name}`;
/** The waiting tool a name means: its name, or `kind:name` when two kinds share one. */
function pick(waiting, name, removal) {
	if (!name) throw new Error(`Name the tool: ramu tools ${removal ? "remove" : "install"} <name>. ramu tools lists them.`);
	const matching = waiting.filter((entry) => (entry.key === name || entry.tool.name === name) && entry.state === "remove" === removal);
	if (matching.length > 1) throw new Error(`Several tools are named ${name}. Use ${matching.map((entry) => entry.key).join(" or ")}.`);
	if (!matching[0]) throw new Error(`Nothing named ${name} is waiting here. ramu tools lists what is.`);
	return matching[0];
}
/**
* Signs this host in to a server that uses OAuth, with the sign-in page opened on any device, such as a phone. A host
* with an HTTPS address finishes by itself; otherwise the page the service redirects to does not load on that device,
* and its address is pasted here, where the same one-time checks apply as on the host.
*/
async function signIn(serverName, call, io) {
	if (!serverName) throw new Error("Name the server: ramu tools sign-in <name>.");
	const server = (await call("mcpConnectors.status")).connections.find((entry) => entry.connection.name === serverName);
	if (!server) throw new Error(`No MCP server named ${serverName} is on this host.`);
	if (server.connection.transport.type !== "http") throw new Error(`${serverName} runs here and has no sign-in.`);
	const started = await call("mcpConnectors.signIn", [server.connection.id]);
	if (!started) {
		io.print(`${serverName} is signed in.`);
		return;
	}
	io.print(`Open this page on any device, such as your phone, and sign in:\n${started.url}`);
	if ((new URL(started.url).searchParams.get("redirect_uri") ?? "").startsWith("https://")) {
		io.print(`Ramu finishes the sign-in when the page says so. Then: ramu tools list.`);
		return;
	}
	const address = await io.secret("After signing in, the page fails to load. Paste its address from the address bar (leave empty to stop): ");
	if (!address) {
		await call("mcpConnectors.cancelSignIn", [server.connection.id]);
		return;
	}
	if (!await call("mcpConnectors.completeSignIn", [server.connection.id, address])) throw new Error("That address does not finish this sign-in. Start again with ramu tools sign-in.");
	io.print(`Signed in to ${serverName}.`);
}
/** Runs `ramu tools [list|install|remove|dismiss|sign-in] [name]` against the running host. */
async function toolsCommand$1(action, name, call, io) {
	if (action === "sign-in") return signIn(name, call, io);
	const status = await call("toolSync.status");
	if (action === "list") {
		if (!status.waiting.length) {
			io.print("Nothing from your other hosts is waiting here.");
			return;
		}
		for (const entry of status.waiting) io.print(`${entry.tool.name} (${KIND[entry.tool.kind]}) ${describe(entry)}`);
		return;
	}
	if (action === "dismiss") {
		const entry = status.waiting.find((item) => item.key === name || item.tool.name === name);
		if (!entry) throw new Error(`Nothing named ${name ?? ""} is waiting here.`);
		await call("toolSync.dismiss", [entry.key]);
		io.print(`Dismissed ${entry.tool.name}. A newer version from ${entry.from} comes back.`);
		return;
	}
	if (action === "remove") {
		const entry = pick(status.waiting, name, true);
		if (!await io.confirm(`Remove ${entry.tool.name} (${KIND[entry.tool.kind]}) here, as on ${entry.from}?`)) return;
		await removeHere(entry.tool, entry.projectId ?? null, call);
		io.print(`Removed ${entry.tool.name}.`);
		return;
	}
	if (action !== "install") throw new Error("Use ramu tools, ramu tools install|remove|dismiss|sign-in <name>.");
	const entry = pick(status.waiting, name, false);
	if (entry.tool.kind === "skill") await installSkill(entry.tool, entry.projectId ?? null, call, io);
	else await addServer(entry, call, io);
}
async function removeHere(tool, projectId, call) {
	if (tool.kind === "skill") {
		const skill = (await call("learning.get")).skills.find((item) => item.name === tool.name && (item.projectId ?? null) === projectId && !item.installation?.source.startsWith("plugin:"));
		if (skill) await call("skills.remove", [skill.id]);
	} else {
		const connectors = await call("connectors.list");
		const owned = new Set(connectors.flatMap((connector) => connector.mcpConnections.map((server) => server.id)));
		const server = (await call("mcpConnectors.status")).connections.find((item) => item.connection.name === tool.name && !item.connection.split && !owned.has(item.connection.id));
		if (server) await call("mcpConnectors.remove", [server.connection.id]);
	}
}
/** Turns a server on for every signed-in login it is offered to; the host applies the other host's tool choices. */
async function turnOn(connection, call) {
	const logins = mcpLogins(await call("settings.app.get"), connection);
	if (!logins.length) return false;
	await call("mcpConnectors.turnOn", [connection.id, logins]);
	return true;
}
async function installSkill(tool, projectId, call, io) {
	const here = (await call("learning.get")).skills.find((skill) => skill.name === tool.name && (skill.projectId ?? null) === projectId);
	if (!tool.source) {
		io.print(`${tool.name}: ${tool.description}\n\n${tool.content ?? ""}`);
		if (!await io.confirm(`${here ? "Replace your" : "Add the"} skill ${tool.name} with this text?`)) return;
		if (here && !here.installation) await call("skills.edit", [
			here.id,
			{
				description: tool.description,
				content: tool.content ?? ""
			},
			here.revision
		]);
		else await call("skills.create", [{
			name: tool.name,
			description: tool.description,
			content: tool.content ?? "",
			projectId
		}]);
		io.print(`Saved ${tool.name}.`);
		return;
	}
	const preview = await call("skills.stage", [{
		source: tool.source,
		skill: tool.name,
		projectId,
		...here?.installation ? { updatingId: here.id } : {}
	}]);
	io.print(`${preview.name}: ${preview.description}\nSource: ${preview.source}\nFiles: ${preview.files.map((file) => `${file.path}${file.script ? " (script)" : ""}`).join(", ")}`);
	if (!await io.confirm(`Install ${preview.name}?`)) {
		await call("skills.cancel", [preview.id]);
		return;
	}
	await call("skills.confirm", [preview.id, {
		projectId,
		providers: [...AGENT_PROVIDERS]
	}]);
	io.print(`Installed ${preview.name}.`);
}
async function addServer(entry, call, io) {
	const tool = entry.tool;
	const { transport } = tool;
	const on = Object.entries(tool.tools).filter(([, choice]) => choice !== "off");
	io.print(`${tool.name} from ${entry.from}\n${transport.type === "http" ? transport.url : [transport.command, ...transport.args].join(" ")}\n${on.length ? `Tools on there: ${on.map(([name, choice]) => choice === "allow" ? name : `${name} (asks)`).join(", ")}` : "Its tools are chosen once it connects."}`);
	if (!await io.confirm(`Add ${tool.name} here?`)) return;
	const added = await call("toolSync.addServer", [entry.key]);
	for (const secret of added.secrets) {
		const value = await io.secret(`${secret} for ${tool.name} (leave empty to add it later): `);
		if (value) await call("mcpConnectors.setSecret", [
			added.connection.id,
			transport.type === "http" ? "header" : "env",
			secret,
			value
		]);
	}
	if (added.connectHere && transport.type === "stdio") {
		io.print(`Added ${tool.name} turned off: install ${transport.command} here, then turn it on in Customize → MCP servers.`);
		return;
	}
	const turned = await turnOn(added.connection, call).catch((error) => {
		io.print(`Added ${tool.name}; it could not turn on yet: ${error.message}`);
		return null;
	});
	if (transport.type === "http" && turned !== null) {
		if (((await call("mcpConnectors.status"))?.connections.find((item) => item.connection.id === added.connection.id))?.status === "sign-in-required" && await io.confirm(`${tool.name} needs a sign-in. Sign in now?`)) await signIn(tool.name, call, io);
	}
	if (turned) io.print(`Added ${tool.name} and turned it on with the same tools as on ${entry.from}.`);
	else if (turned === false) io.print(`Added ${tool.name}. Sign in to a provider here, then turn it on.`);
}
// src/cli/tools.ts
/** Prompts in a terminal; read from piped input otherwise, where a question has no one to ask. */
var terminal = {
	print: (line) => console.log(line),
	confirm: async (question) => {
		if (!interactive()) return /^y(es)?$/i.test((await readLine(`${question} [y/N] `)).trim());
		const answer = await confirm({
			message: question,
			initialValue: false
		});
		if (isCancel(answer)) process.exit(130);
		return answer;
	},
	secret: async (question) => {
		if (!interactive()) return (await readLine(question)).trim();
		const answer = await password({ message: question });
		if (isCancel(answer)) process.exit(130);
		return answer.trim();
	}
};
async function readLine(question) {
	const prompt = createInterface({
		input: process.stdin,
		output: process.stdout
	});
	try {
		return await prompt.question(question);
	} finally {
		prompt.close();
	}
}
function action(name, description, what) {
	return leaf(`tools ${name}`, {
		meta: {
			name,
			description
		},
		args: what ? { name: {
			type: "positional",
			required: true,
			description: what
		} } : {},
		run: async ({ args }) => {
			try {
				await toolsCommand$1(name, typeof args.name === "string" ? args.name : void 0, call, terminal);
			} catch (error) {
				fail(error.message);
			}
		}
	});
}
var toolsCommand = defineCommand({
	meta: {
		name: "tools",
		description: "Skills and MCP servers your other hosts sent here to review"
	},
	default: "list",
	subCommands: {
		list: action("list", "List what is waiting here (the default)"),
		install: action("install", "Review one and install it here; keys it needs are typed here and never shown", "Its name"),
		remove: action("remove", "Remove one here that its other host removed", "Its name"),
		dismiss: action("dismiss", "Drop one from the list until a newer version is sent", "Its name"),
		"sign-in": action("sign-in", "Sign this host in to an MCP server, with the sign-in page opened on any device", "The server name")
	}
});
// src/cli/tunnel.ts
/** What to do instead while Ramu Link cannot be had, one line each. */
var ROUTE_HINTS = {
	link: "ramu tunnel link          Ramu Link, once a slot is free",
	tailscale: "ramu tunnel tailscale     Tailscale Funnel (installed here; private and stable)",
	"own-relay": "ramu tunnel link <relay>  Your own relay on your Cloudflare account (apps/link)",
	quick: "ramu tunnel quick         Cloudflare quick tunnel (temporary address, changes on restart)",
	ngrok: "ramu tunnel ngrok         ngrok (installed here)",
	"install-tailscale": "Install Tailscale on this host and your devices: https://tailscale.com/download"
};
function linkLine(link) {
	if (link.state === "waitlisted") return `Ramu Link is full right now. This host is number ${link.position ?? "?"} in line and switches on its own when a slot frees.`;
	if (link.state === "suspended") return `Ramu Link reached this month's traffic limit and is paused until ${new Date(link.until ?? 0).toLocaleDateString()}.`;
	if (link.state === "taken") return `Your Ramu account's links are all in use (${(link.holders?.length ? link.holders.map((held) => held.name).join(", ") : link.takenBy) ?? "another host"}). Run ramu tunnel release on one of them, or give one back in Settings → Hosts and phones on a desktop.`;
	if (link.state === "signed-out") return "Ramu Link needs the Ramu account. Run ramu account login, then ramu tunnel link.";
	return `Ramu Link is unavailable${link.reason ? `: ${link.reason}` : ""}.`;
}
var KINDS = [
	"link",
	"quick",
	"tailscale",
	"ngrok",
	"off",
	"release"
];
var TOOL = {
	link: "cloudflared",
	quick: "cloudflared",
	tailscale: "tailscale",
	ngrok: "ngrok"
};
var tunnelCommand = leaf("tunnel", {
	meta: {
		name: "tunnel",
		description: "Reach this host from anywhere through a tunnel Ramu runs; alone, shows its state"
	},
	args: {
		kind: {
			type: "positional",
			required: false,
			description: "link (Ramu Link, or your own relay), quick (Cloudflare, no account), tailscale, ngrok, off, or release (gives the Ramu Link slot back)"
		},
		target: {
			type: "positional",
			required: false,
			valueHint: "relay|domain",
			description: "link: your own relay; ngrok: your static domain"
		}
	},
	run: async ({ args }) => {
		const kind = args.kind;
		if (kind && !KINDS.includes(kind)) fail(`Unknown tunnel "${kind}". Use ${KINDS.join(", ")}.`);
		if (args.target && kind !== "link" && kind !== "ngrok") fail("Only link (a relay) and ngrok (a domain) take an address.");
		const extra = args.target ? kind === "ngrok" ? { domain: args.target } : { relay: args.target } : {};
		let status = kind === "release" ? await call("network.releaseLink") : kind ? await call("network.setTunnel", [kind === "off" ? null : {
			kind,
			...extra
		}]) : await call("network.status");
		if (kind && kind !== "off" && status.tunnel?.state === "starting") {
			const progress = interactive() ? spinner() : null;
			progress?.start("Connecting the tunnel");
			for (let wait = 0; status.tunnel?.state === "starting" && wait < 30; wait++) {
				await sleep(500);
				status = await call("network.status");
			}
			progress?.stop(status.tunnel?.state === "running" ? "Connected" : "Done");
		}
		const tunnel = status.tunnel;
		const link = tunnel?.choice?.kind === "link" ? tunnel.link : null;
		if (tunnel && link && link.state !== "active") {
			console.log(linkLine(link));
			const others = recommendRoutes({
				link,
				pool: tunnel.pool ?? null,
				signedIn: link.state !== "signed-out",
				tools: tunnel.tools
			}).filter((option) => option.kind !== "link").map((option) => ROUTE_HINTS[option.kind]);
			if (others.length) console.log(`Meanwhile:\n${others.map((hint) => `  ${hint}`).join("\n")}`);
		} else if (kind === "release") console.log("Ramu Link released. Devices reach this host on your network or VPN.");
		else if (!tunnel?.choice) console.log("No tunnel. Devices reach this host on your network or VPN.");
		else if (tunnel.state === "running") console.log(`Reachable at ${tunnel.url}. Pair a device with ramu pair.`);
		else if (tunnel.state === "missing") console.log(`${TOOL[tunnel.choice.kind]} is not installed. Install it, then run this again.`);
		else console.log(`Tunnel ${tunnel.state}${tunnel.error ? `: ${tunnel.error}` : ""}`);
	}
});
// src/userService.ts
var LABEL = "app.ramu.server";
var xml = (text) => text.replace(/[&<>"']/g, (char) => ({
	"&": "&amp;",
	"<": "&lt;",
	">": "&gt;",
	"\"": "&quot;",
	"'": "&apos;"
})[char]);
/** systemd splits ExecStart on spaces; quote each word and escape what it treats specially. */
var unitWord = (text) => `"${text.replace(/\\/g, "\\\\").replace(/"/g, "\\\"").replace(/%/g, "%%")}"`;
function systemdUnit(node, cli, dataDir) {
	return `[Unit]
Description=Ramu workspace server
After=network-online.target

[Service]
ExecStart=${[
		node,
		cli,
		"serve",
		...dataDir ? ["--data-dir", dataDir] : []
	].map(unitWord).join(" ")}
Restart=on-failure

[Install]
WantedBy=default.target
`;
}
function launchAgent(node, cli, dataDir) {
	return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>${LABEL}</string>
  <key>ProgramArguments</key>
  <array>
${[
		node,
		cli,
		"serve",
		...dataDir ? ["--data-dir", dataDir] : []
	].map((arg) => `    <string>${xml(arg)}</string>`).join("\n")}
  </array>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><dict><key>SuccessfulExit</key><false/></dict>
</dict>
</plist>
`;
}
function installUserService(cli, dataDir) {
	const node = process.execPath;
	if (process.platform === "linux") {
		const dir = join(process.env.XDG_CONFIG_HOME ?? join(homedir(), ".config"), "systemd", "user");
		mkdirSync(dir, { recursive: true });
		const path = join(dir, "ramu.service");
		writeFileSync(path, systemdUnit(node, cli, dataDir));
		const reload = spawnSync("systemctl", ["--user", "daemon-reload"], { stdio: "ignore" });
		const enable = spawnSync("systemctl", [
			"--user",
			"enable",
			"--now",
			"ramu.service"
		], { stdio: "ignore" });
		if (reload.status !== 0 || enable.status !== 0) return {
			installed: false,
			reason: `Wrote ${path}, but systemctl --user could not start it.`
		};
		return {
			installed: true,
			path
		};
	}
	if (process.platform === "darwin") {
		const dir = join(homedir(), "Library", "LaunchAgents");
		mkdirSync(dir, { recursive: true });
		const path = join(dir, `${LABEL}.plist`);
		writeFileSync(path, launchAgent(node, cli, dataDir));
		const domain = `gui/${process.getuid?.() ?? 0}`;
		spawnSync("launchctl", ["bootout", `${domain}/${LABEL}`], { stdio: "ignore" });
		if (spawnSync("launchctl", [
			"bootstrap",
			domain,
			path
		], { stdio: "ignore" }).status !== 0) return {
			installed: false,
			reason: `Wrote ${path}, but launchctl could not load it.`
		};
		return {
			installed: true,
			path
		};
	}
	return {
		installed: false,
		reason: "Keep `ramu serve` running in a terminal on this computer."
	};
}
// src/cli/up.ts
var upCommand = leaf("up", {
	meta: {
		name: "up",
		description: "Set up how other devices reach this host, keep it running as a service, and pair one"
	},
	args: {
		"private-network": {
			type: "boolean",
			description: "Let devices on your private network reach this host",
			negativeDescription: "Turn network access off"
		},
		yes: {
			type: "boolean",
			alias: "y",
			description: "Accept the defaults without asking (without a terminal it never asks)"
		}
	},
	run: async ({ args }) => {
		const asking = interactive() && !args.yes;
		const ask = async (message, fallback) => {
			if (!asking) return fallback;
			const answer = await confirm({
				message,
				initialValue: fallback
			});
			if (isCancel(answer)) process.exit(130);
			return answer;
		};
		let wantPrivate = globals["private-network"] ? true : args["private-network"] === false ? false : args.yes ? true : void 0;
		const status = () => runtimeInvoke(config().socketPath, "background.status").catch(() => null);
		let running = await status();
		if (!running && /[\\/]_npx[\\/]/.test(process.argv[1] ?? "")) fail("Install Ramu first so its service has a lasting home: npm install --global @akalstack/ramu, then ramu up.");
		if (!running && fromApp()) fail("Open Ramu, or turn on Start at login in Settings > Background, then run ramu up again.");
		if (!running) {
			if (!await ask("Ramu is not running. Keep it running in the background on this computer?", true)) fail("Start it with ramu serve, then run ramu up again.");
			const outcome = installUserService(process.argv[1] ?? "", typeof globals["data-dir"] === "string" ? globals["data-dir"] : void 0);
			if (!outcome.installed) fail(outcome.reason);
			console.log(`Installed ${outcome.path}`);
			const progress = interactive() ? spinner() : null;
			progress?.start("Starting Ramu");
			for (let i = 0; i < 30 && !running; i++) {
				await sleep(1e3);
				running = await status();
			}
			progress?.stop(running ? "Ramu is running" : "Ramu did not start");
			if (!running) fail("The service did not start. Check journalctl --user -u ramu or Console.app.");
		}
		let network = await call("network.status");
		if (wantPrivate === void 0) {
			if (!asking && !network.reachable) fail("Name how devices reach this host: --private-network (or --yes).");
			wantPrivate = await ask("Let devices on your private network (Tailscale, WireGuard or a LAN you trust) reach this host?", true);
		}
		if (wantPrivate && !network.enabled) {
			if (network.source === "command-line") fail("Network access was set with --listen; change it there.");
			network = await call("network.configure", [{
				enabled: true,
				host: "0.0.0.0",
				port: DEFAULT_NETWORK_PORT,
				acceptUnencrypted: true,
				discoverable: false
			}]);
			console.log(`Listening on port ${network.port} for devices on your private network.`);
		} else if (!wantPrivate && network.enabled && network.source !== "command-line") await call("network.configure", [{
			...network,
			enabled: false,
			acceptUnencrypted: !network.tls
		}]);
		network = await call("network.status");
		for (const line of reachLines(network)) console.log(line);
		if (!network.reachable) {
			console.log("Nothing can reach this host from another device yet.");
			return;
		}
		const offer = await call("network.pair");
		console.log(`\nPair a device with code  ${offer.code}  (works once, expires in ${Math.round(PAIRING_TTL_MS / 6e4)} minutes)`);
		for (const { url, interface: via } of offer.urls) console.log(`  ${url}  (${via})`);
	}
});
// src/cli/main.ts
var FOOTER = `Global options work before or after the command, as --name value or --name=value.

Environment: RAMU_USER_DATA, RAMU_SOCKET, RAMU_LISTEN, RAMU_DEVICES_FILE, RAMU_WORKTREES,
             RAMU_ALLOW_PLAINTEXT_REMOTE, RAMU_DISCOVERABLE, RAMU_TLS_CERT, RAMU_TLS_KEY, RAMU_PUBLIC_URL,
             RAMU_DEVICE_TOKEN_DAYS (30 or never),
             RAMU_BROWSER_ORIGINS (comma-separated exact origins),
             RAMU_BROWSER_EXECUTABLE (optional host Chromium executable; Setup checks its sandbox).
A paired device has the same control as the desktop app, including shell access. Pair only devices you own.`;
function ramuCommand(version) {
	return defineCommand({
		meta: {
			name: "ramu",
			version,
			description: "Ramu workspace server (agents, files, Git, terminals, routines)"
		},
		args: GLOBAL_ARGS,
		default: "serve",
		subCommands: {
			serve: serveCommand,
			status: statusCommand$1,
			stop: stopCommand,
			restart: restartCommand,
			up: upCommand,
			pair: pairCommand,
			devices: devicesCommand,
			thread: threadCommand,
			hosts: hostsCommand,
			tunnel: tunnelCommand,
			account: accountCommand,
			browser: browserCommand,
			tools: toolsCommand
		}
	});
}
/** Turns the global flags into the environment the server and its profile read. */
function applyGlobals() {
	const text = (name) => {
		const value = globals[name];
		return typeof value === "string" ? value : void 0;
	};
	const dataDir = text("data-dir"), listen = text("listen"), worktrees = text("worktrees"), publicUrl = text("public-url");
	if (dataDir) process.env.RAMU_USER_DATA = dataDir;
	if (worktrees) process.env.RAMU_WORKTREES = worktrees;
	if (listen) {
		try {
			parseListen(listen);
		} catch (error) {
			fail(error.message);
		}
		process.env.RAMU_LISTEN = listen;
	}
	if (globals["private-network"]) process.env.RAMU_ALLOW_PLAINTEXT_REMOTE = "1";
	if (globals.discoverable) process.env.RAMU_DISCOVERABLE = "1";
	if (text("tls-cert")) process.env.RAMU_TLS_CERT = text("tls-cert");
	if (text("tls-key")) process.env.RAMU_TLS_KEY = text("tls-key");
	if (publicUrl) {
		try {
			parsePublicUrl(publicUrl);
		} catch (error) {
			fail(error.message);
		}
		process.env.RAMU_PUBLIC_URL = publicUrl;
	}
}
async function main(argv) {
	let rest;
	try {
		const split = splitGlobalFlags(argv);
		Object.assign(globals, split.globals);
		rest = split.rest;
	} catch (error) {
		if (error instanceof CliUsageError) fail(`${error.message}. Run ramu --help.`);
		throw error;
	}
	const version = runtimeVersion(process.argv[1] ?? "");
	if (rest.some((arg) => arg === "-v" || arg === "--version")) {
		console.log(version);
		return;
	}
	applyGlobals();
	const root = ramuCommand(version);
	await runMain(root, {
		rawArgs: rest,
		showUsage: async (cmd, parent) => {
			const parentMeta = parent && parent !== root ? await resolve$1(parent.meta) : void 0;
			const named = parentMeta ? {
				...parent,
				meta: {
					...parentMeta,
					name: `ramu ${parentMeta.name}`
				}
			} : parent;
			console.log(`${await renderUsage(cmd, named)}\n`);
			if (cmd === root) console.log(`${FOOTER}\n`);
		}
	});
}
async function resolve$1(value) {
	return typeof value === "function" ? value() : value;
}
export { main };
