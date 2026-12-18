import { getRequestListener } from "@hono/node-server";
import { existsSync, readFileSync } from "node:fs";
import { Hono } from "hono";
import { serveStatic } from "@hono/node-server/serve-static";
import { z } from "zod";
// server/fixtures/provider.ts
var PROPOSAL_DIR = new URL("./proposals/", import.meta.url);
/**
* Fixture provider: serves bundled proposal controllers after a configurable
* delay (docs/03 §5, docs/08 §6). Each parallel call receives the next
* proposal in deterministic order.
*/
var FixtureProvider = class {
	id = "fixture";
	delayMs;
	proposalNames;
	cursor = 0;
	constructor(options = {}) {
		this.delayMs = Math.max(0, Math.floor(options.delayMs ?? 0));
		this.proposalNames = options.proposals ?? [
			"backup-first",
			"south-meter",
			"night-power"
		];
	}
	async propose(briefing, n, signal) {
		const count = Math.max(0, Math.min(n, this.proposalNames.length));
		const start = this.cursor;
		this.cursor = (this.cursor + Math.max(1, count)) % this.proposalNames.length;
		await delay(this.delayMs, signal);
		const proposals = [];
		for (let i = 0; i < count; i++) proposals.push(loadProposal(this.proposalNames[(start + i) % this.proposalNames.length]));
		return {
			proposals,
			provider: this.id,
			model: "fixture",
			ttftMs: this.delayMs,
			latencyMs: this.delayMs,
			usage: {
				prompt: 0,
				cached: 0,
				completion: 0
			}
		};
	}
};
function loadProposal(name) {
	const code = readProposalSource(name);
	const diagnosis = matchHeader(code, "DIAGNOSIS") ?? `fixture ${name}`;
	const expect = matchHeader(code, "EXPECT") ?? `fixture ${name} output`;
	return {
		code,
		diagnosis: diagnosis.slice(0, 200),
		expect: expect.slice(0, 120)
	};
}
function readProposalSource(name) {
	const bundled = new URL(`${name}.js`, PROPOSAL_DIR);
	try {
		return readFileSync(bundled, "utf8");
	} catch {
		try {
			return readFileSync(new URL(`../server/fixtures/proposals/${name}.js`, import.meta.url), "utf8");
		} catch {
			return readFileSync(`${process.cwd()}/server/fixtures/proposals/${name}.js`, "utf8");
		}
	}
}
function matchHeader(source, key) {
	const pattern = new RegExp(`^//\\s*${key}:\\s*(.*)$`, "m");
	const match = source.match(pattern);
	return match === null ? null : match[1].trim();
}
function delay(ms, signal) {
	if (signal.aborted) return Promise.reject(/* @__PURE__ */ new Error("aborted"));
	if (ms <= 0) return Promise.resolve();
	return new Promise((resolve, reject) => {
		const timer = setTimeout(() => {
			cleanup();
			resolve();
		}, ms);
		const onAbort = () => {
			clearTimeout(timer);
			cleanup();
			reject(/* @__PURE__ */ new Error("aborted"));
		};
		const cleanup = () => {
			signal.removeEventListener("abort", onAbort);
		};
		signal.addEventListener("abort", onAbort, { once: true });
	});
}
// server/limits.ts
var DEFAULT_RATE_LIMIT = 30;
var DEFAULT_RATE_WINDOW_MS = 3e5;
var DEFAULT_DAILY_TOKEN_BUDGET = 3191400;
/** In-memory per-IP sliding-window limit and daily token budget. */
function createLimits(options = {}) {
	const dailyBudget = options.dailyTokenBudget ?? DEFAULT_DAILY_TOKEN_BUDGET;
	const rateLimit = options.rateLimit ?? DEFAULT_RATE_LIMIT;
	const rateWindowMs = options.rateWindowMs ?? DEFAULT_RATE_WINDOW_MS;
	const requests = /* @__PURE__ */ new Map();
	let dayKey = "";
	let spent = 0;
	const ensureDay = (now) => {
		const key = new Date(now).toISOString().slice(0, 10);
		if (key !== dayKey) {
			dayKey = key;
			spent = 0;
		}
	};
	return {
		allowRequest(ip, now) {
			const cutoff = now - rateWindowMs;
			const previous = requests.get(ip) ?? [];
			const recent = [];
			for (let i = 0; i < previous.length; i++) if (previous[i] > cutoff) recent.push(previous[i]);
			if (recent.length >= rateLimit) {
				requests.set(ip, recent);
				return false;
			}
			recent.push(now);
			requests.set(ip, recent);
			return true;
		},
		canSpend(now) {
			ensureDay(now);
			return dailyBudget > 0 && spent < dailyBudget;
		},
		recordTokens(tokens, now) {
			ensureDay(now);
			if (Number.isFinite(tokens) && tokens > 0) spent += Math.floor(tokens);
		}
	};
}
// src/contracts/schemas.ts
var IdSchema = z.string().min(1);
var LaneSettingSchema = z.strictObject({
	lane: IdSchema,
	weight: z.int().min(0).max(10),
	minUnits: z.int().min(0)
});
var BackupSchema = z.strictObject({
	enabled: z.boolean(),
	minBatteryPct: z.int().min(0).max(100)
});
var RoutingSchema = z.enum(["shortest", "least_congested"]);
var SettingsSchema = z.strictObject({
	lanes: z.array(LaneSettingSchema),
	powerOrder: z.array(IdSchema),
	backup: BackupSchema,
	routing: RoutingSchema,
	avoid: z.array(IdSchema)
});
var PartialSettingsSchema = z.strictObject({
	lanes: z.array(LaneSettingSchema).optional(),
	powerOrder: z.array(IdSchema).optional(),
	backup: BackupSchema.optional(),
	routing: RoutingSchema.optional(),
	avoid: z.array(IdSchema).optional()
});
var CondSchema = z.strictObject({
	sensor: IdSchema,
	op: z.enum([
		"<",
		"<=",
		">",
		">=",
		"=="
	]),
	value: z.int()
});
var RuleSchema = z.strictObject({
	note: z.string().max(80),
	when: z.array(CondSchema).min(1).max(3),
	set: PartialSettingsSchema
});
var PolicySchema = z.strictObject({
	v: z.literal(1),
	name: z.string().max(40),
	base: SettingsSchema,
	rules: z.array(RuleSchema).max(6)
});
var CloseCrossingCommandSchema = z.strictObject({
	kind: z.literal("close_crossing"),
	target: IdSchema,
	durationTicks: z.int().min(100).max(1800)
});
var CutPowerCommandSchema = z.strictObject({
	kind: z.literal("cut_power"),
	source: z.enum(["solar", "firm"]),
	pct: z.int().min(10).max(100),
	durationTicks: z.int().min(1)
});
var SlowMachineCommandSchema = z.strictObject({
	kind: z.literal("slow_machine"),
	target: IdSchema,
	factor: z.int().min(2).max(4),
	durationTicks: z.int().min(1)
});
var SlowLoadedUnitsCommandSchema = z.strictObject({
	kind: z.literal("slow_loaded_units"),
	factor: z.int().min(2).max(4),
	durationTicks: z.int().min(1)
});
var AddUnitsCommandSchema = z.strictObject({
	kind: z.literal("add_units"),
	count: z.int().min(1).max(6)
});
var PlayerCommandSchema = z.discriminatedUnion("kind", [
	CloseCrossingCommandSchema,
	CutPowerCommandSchema,
	SlowMachineCommandSchema,
	SlowLoadedUnitsCommandSchema,
	AddUnitsCommandSchema
]);
var SystemCommandSchema = z.strictObject({
	kind: z.literal("set_controller"),
	controllerId: IdSchema,
	candidateId: IdSchema
});
z.strictObject({
	id: IdSchema,
	expectedRevision: z.int().min(0).nullable(),
	cmd: z.discriminatedUnion("kind", [
		CloseCrossingCommandSchema,
		CutPowerCommandSchema,
		SlowMachineCommandSchema,
		SlowLoadedUnitsCommandSchema,
		AddUnitsCommandSchema,
		SystemCommandSchema
	])
});
z.discriminatedUnion("kind", [z.strictObject({
	kind: z.literal("policy"),
	policy: PolicySchema
}), z.strictObject({
	kind: z.literal("code"),
	code: z.string()
})]);
z.strictObject({
	code: z.string(),
	diagnosis: z.string().max(200),
	expect: z.string().max(120)
});
// src/contracts/scenario-data.ts
/**
* Split River Works (docs/04 §2 starter data, tuned in WP2). Pure data so both
* the simulation scenarios module and the server prompt builder can read it.
*/
var machineNodes = [
	{
		id: "mine_iron",
		x: 3,
		y: 5
	},
	{
		id: "smelter",
		x: 9,
		y: 5
	},
	{
		id: "mine_copper",
		x: 4,
		y: 17
	},
	{
		id: "refinery",
		x: 20,
		y: 6
	},
	{
		id: "mill",
		x: 22,
		y: 14
	},
	{
		id: "assembly",
		x: 26,
		y: 10
	},
	{
		id: "dock",
		x: 29,
		y: 10
	},
	{
		id: "mine_backup",
		x: 28,
		y: 19
	}
];
var junctionNodes = [
	{
		id: "w_hub",
		x: 12,
		y: 10
	},
	{
		id: "cw",
		x: 14,
		y: 10
	},
	{
		id: "ce",
		x: 17,
		y: 10
	},
	{
		id: "sw",
		x: 14,
		y: 21
	},
	{
		id: "se",
		x: 17,
		y: 21
	},
	{
		id: "e_hub",
		x: 20,
		y: 10
	}
];
var nodes = [...machineNodes, ...junctionNodes];
function nodeCoord(id) {
	const node = nodes.find((n) => n.id === id);
	if (!node) throw new Error(`split-river: unknown node ${id}`);
	return node;
}
function edgeId(from, to) {
	return `e_${from}_${to}`;
}
/** Final tuned edge capacity (WP2 step 5). */
var EDGE_CAPACITY = 4;
/** Final tuned bridge capacities (WP2 step 5). */
var CENTRAL_BRIDGE_CAPACITY = 3;
var SOUTH_BRIDGE_CAPACITY = 1;
/** Final tuned bridge length in ticks (WP2 step 5). */
var BRIDGE_LENGTH_TICKS = 54;
/** Final tuned port service time (WP2 step 5). */
var SERVICE_TICKS = 7;
var undirectedLinks = [
	["mine_copper", "w_hub"],
	["mine_copper", "sw"],
	["smelter", "w_hub"],
	["w_hub", "cw"],
	["w_hub", "sw"],
	["cw", "ce"],
	["sw", "se"],
	["ce", "e_hub"],
	["e_hub", "refinery"],
	["e_hub", "mill"],
	["e_hub", "assembly"],
	["se", "mill"],
	["se", "mine_backup"],
	["mine_backup", "mill"],
	["refinery", "assembly"],
	["mill", "assembly"],
	["assembly", "dock"]
];
var bridgePairs = [{
	pair: ["cw", "ce"],
	capacity: CENTRAL_BRIDGE_CAPACITY
}, {
	pair: ["sw", "se"],
	capacity: SOUTH_BRIDGE_CAPACITY
}];
function bridgeConfig(from, to) {
	for (let i = 0; i < bridgePairs.length; i++) {
		const entry = bridgePairs[i];
		const [a, b] = entry.pair;
		if (a === from && b === to || a === to && b === from) return {
			capacity: entry.capacity,
			lengthTicks: BRIDGE_LENGTH_TICKS
		};
	}
	return null;
}
function makeEdge(from, to, capacity, lengthTicks) {
	const a = nodeCoord(from);
	const b = nodeCoord(to);
	return {
		id: edgeId(from, to),
		from,
		to,
		lengthTicks: lengthTicks ?? (Math.abs(a.x - b.x) + Math.abs(a.y - b.y)) * 2,
		capacity
	};
}
function makeEdges() {
	const edges = [];
	for (const [a, b] of undirectedLinks) {
		const forward = bridgeConfig(a, b);
		const backward = bridgeConfig(b, a);
		edges.push(makeEdge(a, b, forward?.capacity ?? EDGE_CAPACITY, forward?.lengthTicks));
		edges.push(makeEdge(b, a, backward?.capacity ?? EDGE_CAPACITY, backward?.lengthTicks));
	}
	return edges;
}
var splitRiverScenario = {
	id: "split-river",
	version: 1,
	grid: {
		w: 32,
		h: 24
	},
	nodes,
	edges: makeEdges(),
	crossings: [{
		id: "bridge_central",
		edges: [edgeId("cw", "ce"), edgeId("ce", "cw")]
	}, {
		id: "bridge_south",
		edges: [edgeId("sw", "se"), edgeId("se", "sw")]
	}],
	machines: [
		{
			id: "mine_iron",
			kind: "mine",
			node: "mine_iron",
			inputs: [],
			outputs: [{
				item: "iron_ore",
				qty: 2
			}],
			cycleTicks: 40,
			draw: 2,
			bufferCap: 12,
			serviceTicks: SERVICE_TICKS,
			startsEnabled: true
		},
		{
			id: "smelter",
			kind: "smelter",
			node: "smelter",
			inputs: [{
				item: "iron_ore",
				qty: 2
			}],
			outputs: [{
				item: "plate",
				qty: 2
			}],
			cycleTicks: 40,
			draw: 3,
			bufferCap: 12,
			serviceTicks: SERVICE_TICKS,
			startsEnabled: true
		},
		{
			id: "mine_copper",
			kind: "mine",
			node: "mine_copper",
			inputs: [],
			outputs: [{
				item: "copper_ore",
				qty: 2
			}],
			cycleTicks: 40,
			draw: 2,
			bufferCap: 12,
			serviceTicks: SERVICE_TICKS,
			startsEnabled: true
		},
		{
			id: "refinery",
			kind: "refinery",
			node: "refinery",
			inputs: [{
				item: "copper_ore",
				qty: 2
			}],
			outputs: [{
				item: "wire",
				qty: 2
			}],
			cycleTicks: 40,
			draw: 3,
			bufferCap: 12,
			serviceTicks: SERVICE_TICKS,
			startsEnabled: true
		},
		{
			id: "mill",
			kind: "mill",
			node: "mill",
			inputs: [{
				item: "plate",
				qty: 2
			}],
			outputs: [{
				item: "gear",
				qty: 1
			}],
			cycleTicks: 40,
			draw: 2,
			bufferCap: 12,
			serviceTicks: SERVICE_TICKS,
			startsEnabled: true
		},
		{
			id: "assembly",
			kind: "assembly",
			node: "assembly",
			inputs: [{
				item: "gear",
				qty: 1
			}, {
				item: "wire",
				qty: 2
			}],
			outputs: [{
				item: "module",
				qty: 1
			}],
			cycleTicks: 40,
			draw: 4,
			bufferCap: 12,
			serviceTicks: SERVICE_TICKS,
			startsEnabled: true
		},
		{
			id: "dock",
			kind: "dock",
			node: "dock",
			inputs: [{
				item: "module",
				qty: 1
			}],
			outputs: [],
			cycleTicks: 0,
			draw: 0,
			bufferCap: 12,
			serviceTicks: SERVICE_TICKS,
			startsEnabled: true
		},
		{
			id: "mine_backup",
			kind: "mine",
			node: "mine_backup",
			inputs: [],
			outputs: [{
				item: "copper_ore",
				qty: 2
			}],
			cycleTicks: 80,
			draw: 8,
			bufferCap: 12,
			serviceTicks: SERVICE_TICKS,
			startsEnabled: false
		}
	],
	belts: [{
		from: "mine_iron",
		to: "smelter",
		item: "iron_ore",
		intervalTicks: 20
	}],
	lanes: [
		{
			id: "cu",
			item: "copper_ore",
			from: "mine_copper",
			to: "refinery"
		},
		{
			id: "pl",
			item: "plate",
			from: "smelter",
			to: "mill"
		},
		{
			id: "wi",
			item: "wire",
			from: "refinery",
			to: "assembly"
		},
		{
			id: "ge",
			item: "gear",
			from: "mill",
			to: "assembly"
		},
		{
			id: "mo",
			item: "module",
			from: "assembly",
			to: "dock"
		},
		{
			id: "bk",
			item: "copper_ore",
			from: "mine_backup",
			to: "refinery"
		}
	],
	fleet: {
		haulers: 12,
		startNode: "e_hub",
		cargoCap: 4
	},
	power: {
		firm: 12,
		solar: 10,
		batteryCap: 2400
	},
	day: {
		lengthTicks: 1200,
		lightTicks: 800
	},
	limits: {
		maxRules: 6,
		maxConds: 3,
		cooldownTicks: 200
	}
};
var MAX_TOKENS$1 = 1200;
var ENDPOINT$1 = "https://api.fireworks.ai/inference/v1/chat/completions";
var SelectedEntitySchema = z.strictObject({
	kind: z.enum(["crossing", "machine"]),
	id: z.string().min(1).max(80)
});
var ValidTargetsSchema = z.strictObject({
	crossings: z.array(z.string().min(1).max(80)).max(32),
	machines: z.array(z.string().min(1).max(80)).max(32)
});
var CommandRequestSchema = z.strictObject({
	text: z.string().trim().min(1).max(500),
	selectedEntity: SelectedEntitySchema.nullable(),
	validTargets: ValidTargetsSchema
});
var CommandModelResponseSchema = z.union([z.strictObject({ command: PlayerCommandSchema }), z.strictObject({
	clarify: z.string().min(1).max(300),
	options: z.array(PlayerCommandSchema).min(1).max(4)
})]);
var CROSSING_ALIASES = {
	central: "bridge_central",
	"central bridge": "bridge_central",
	bridge_central: "bridge_central",
	south: "bridge_south",
	"south bridge": "bridge_south",
	bridge_south: "bridge_south"
};
var MACHINE_ALIASES = {
	"iron mine": "mine_iron",
	mine_iron: "mine_iron",
	smelter: "smelter",
	"copper mine": "mine_copper",
	mine_copper: "mine_copper",
	refinery: "refinery",
	"parts mill": "mill",
	mill: "mill",
	assembly: "assembly",
	"export dock": "dock",
	dock: "dock",
	"backup mine": "mine_backup",
	mine_backup: "mine_backup"
};
function isAllowedCommand(command, request) {
	if (!PlayerCommandSchema.safeParse(command).success) return false;
	if (command.kind === "close_crossing") return request.validTargets.crossings.includes(command.target);
	if (command.kind === "slow_machine") return request.validTargets.machines.includes(command.target);
	return true;
}
function clarifyOptions(request) {
	const crossings = request.validTargets.crossings;
	const machines = request.validTargets.machines;
	const selected = request.selectedEntity ?? null;
	const options = [];
	if (selected !== null && selected.kind === "crossing" && crossings.includes(selected.id)) options.push({
		kind: "close_crossing",
		target: selected.id,
		durationTicks: 600
	}, {
		kind: "close_crossing",
		target: selected.id,
		durationTicks: 1800
	}, {
		kind: "add_units",
		count: 2
	});
	else if (selected !== null && selected.kind === "machine" && machines.includes(selected.id)) options.push({
		kind: "slow_machine",
		target: selected.id,
		factor: 2,
		durationTicks: 300
	}, {
		kind: "slow_machine",
		target: selected.id,
		factor: 4,
		durationTicks: 300
	}, {
		kind: "add_units",
		count: 2
	});
	else {
		if (crossings.length > 0) options.push({
			kind: "close_crossing",
			target: crossings[0],
			durationTicks: 600
		});
		if (machines.length > 0) options.push({
			kind: "slow_machine",
			target: machines[0],
			factor: 2,
			durationTicks: 300
		});
		options.push({
			kind: "slow_loaded_units",
			factor: 2,
			durationTicks: 600
		});
		options.push({
			kind: "add_units",
			count: 2
		});
	}
	return options.filter((command) => isAllowedCommand(command, request)).slice(0, 4);
}
function clarifyResponse(request, message) {
	return {
		clarify: message,
		options: clarifyOptions(request)
	};
}
function parseDurationTicks(lower, defaultTicks) {
	const seconds = lower.match(/(\d+(?:\.\d+)?)\s*(?:seconds?|secs?|s)\b/);
	if (seconds !== null) return Math.round(Number.parseFloat(seconds[1]) * 10);
	const minutes = lower.match(/(\d+(?:\.\d+)?)\s*(?:minutes?|mins?|m)\b/);
	if (minutes !== null) return Math.round(Number.parseFloat(minutes[1]) * 60 * 10);
	if (/\bhalf\s+(?:a\s+)?minute\b/.test(lower)) return 300;
	if (/\b(?:a|one)\s+minute\b/.test(lower)) return 600;
	if (/\b(?:two|2)\s+minutes?\b/.test(lower)) return 1200;
	if (/\b(?:three|3)\s+minutes?\b/.test(lower)) return 1800;
	if (/\b(?:a|one)\s+second\b/.test(lower)) return 10;
	return defaultTicks;
}
function parseFactor(lower) {
	if (/\bhalf\s+as\s+fast\b|\bhalf\s+speed\b|\bhalf[- ]speed\b|\bslow\b.*\bby\s+half\b/.test(lower)) return 2;
	if (/\b(?:one\s+)?third\s+as\s+fast\b|\bthird\s+speed\b/.test(lower)) return 3;
	if (/\bquarter\s+as\s+fast\b|\bquarter\s+speed\b|\bfourth\s+as\s+fast\b/.test(lower)) return 4;
	if (/\btwice\s+as\s+slow\b/.test(lower)) return 2;
	const match = lower.match(/\b(?:factor|x)\s*([234])\b|\b([234])\s*x\b/);
	if (match !== null) return Number.parseInt(match[1] ?? match[2] ?? "", 10);
	return null;
}
function parseCount(lower) {
	const digits = lower.match(/\b([1-6])\b/);
	if (digits !== null) return Number.parseInt(digits[1], 10);
	if (/\b(?:a|one)\b/.test(lower)) return 1;
	if (/\b(?:two|pair)\b/.test(lower)) return 2;
	if (/\bthree\b/.test(lower)) return 3;
	if (/\bfour\b/.test(lower)) return 4;
	if (/\bfive\b/.test(lower)) return 5;
	if (/\bsix\b/.test(lower)) return 6;
	return 2;
}
function parsePercent(lower) {
	const match = lower.match(/(\d+(?:\.\d+)?)\s*(?:%|percent\b|per\s+cent\b)/);
	if (match !== null) return Math.round(Number.parseFloat(match[1]));
	if (/\bhalf\b/.test(lower)) return 50;
	if (/\bquarter\b/.test(lower)) return 25;
	if (/\b(?:full|all)\b/.test(lower)) return 100;
	return 50;
}
function resolveCrossingTarget(lower, request) {
	const crossings = request.validTargets.crossings;
	for (const [alias, id] of Object.entries(CROSSING_ALIASES)) if (crossings.includes(id) && new RegExp(`\\b${alias.replace(/_/g, "[ _]")}\\b`).test(lower)) return id;
	for (const id of crossings) if (lower.includes(id.toLowerCase())) return id;
	if (/\b(east|west|north)\b/.test(lower)) return null;
	const selected = request.selectedEntity;
	if (selected !== void 0 && selected !== null && selected.kind === "crossing") {
		if (crossings.includes(selected.id)) return selected.id;
	}
	if (crossings.length === 1 && /\bbridge\b|\bcrossing\b/.test(lower)) return crossings[0];
	return null;
}
function resolveMachineTarget(lower, request) {
	const machines = request.validTargets.machines;
	for (const [alias, id] of Object.entries(MACHINE_ALIASES)) if (machines.includes(id) && new RegExp(`\\b${alias.replace(/_/g, "[ _]")}\\b`).test(lower)) return id;
	for (const id of machines) if (lower.includes(id.toLowerCase())) return id;
	const selected = request.selectedEntity;
	if (selected !== void 0 && selected !== null && selected.kind === "machine") {
		if (machines.includes(selected.id)) return selected.id;
	}
	return null;
}
function parseFixtureCommand(request) {
	const lower = request.text.toLowerCase().replace(/\s+/g, " ").trim();
	if (/\b(close|shut)\b/.test(lower)) {
		const target = resolveCrossingTarget(lower, request);
		if (target === null) return clarifyResponse(request, "Which crossing should I close?");
		const command = {
			kind: "close_crossing",
			target,
			durationTicks: parseDurationTicks(lower, 600)
		};
		if (!isAllowedCommand(command, request)) return clarifyResponse(request, "That closure is outside the allowed range.");
		return { command };
	}
	const mentionsLoaded = /\bloaded\b/.test(lower) && /\b(robot|robots|hauler|haulers|unit|units|truck|trucks|vehicle|vehicles)\b/.test(lower);
	const mentionsSpeed = /\b(slow|fast|speed|half|quarter|third|factor|x\s*[234]|[234]\s*x)\b/.test(lower);
	if (mentionsLoaded && mentionsSpeed) {
		const command = {
			kind: "slow_loaded_units",
			factor: parseFactor(lower) ?? 2,
			durationTicks: parseDurationTicks(lower, 600)
		};
		if (!isAllowedCommand(command, request)) return clarifyResponse(request, "That speed change is outside the allowed range.");
		return { command };
	}
	if (/\b(slow|slowdown|slow down)\b/.test(lower) || parseFactor(lower) !== null) {
		const target = resolveMachineTarget(lower, request);
		if (target !== null) {
			const command = {
				kind: "slow_machine",
				target,
				factor: parseFactor(lower) ?? 2,
				durationTicks: parseDurationTicks(lower, 300)
			};
			if (!isAllowedCommand(command, request)) return clarifyResponse(request, "That machine slowdown is outside the allowed range.");
			return { command };
		}
	}
	if (/\b(cut|reduce|drop|blackout|outage)\b/.test(lower) && /\b(power|electric|electricity|firm|solar|grid)\b/.test(lower)) {
		const command = {
			kind: "cut_power",
			source: /\bsolar\b/.test(lower) ? "solar" : "firm",
			pct: parsePercent(lower),
			durationTicks: parseDurationTicks(lower, 600)
		};
		if (!isAllowedCommand(command, request)) return clarifyResponse(request, "That power cut is outside the allowed range.");
		return { command };
	}
	if (/\b(add|send|deploy|extra)\b/.test(lower) && /\b(hauler|haulers|robot|robots|unit|units|truck|trucks|vehicle|vehicles)\b/.test(lower)) {
		const command = {
			kind: "add_units",
			count: parseCount(lower)
		};
		if (!isAllowedCommand(command, request)) return clarifyResponse(request, "That number of haulers is outside the allowed range.");
		return { command };
	}
	return clarifyResponse(request, "I could not map that to a valid command. Pick one of these:");
}
function buildCommandPrompt(request, previousError) {
	return {
		system: [
			"You translate a player text command into one ENTROPY factory command.",
			"Return only a bare JSON object, no markdown or prose.",
			"If the text is ambiguous or nonsense, return {\"clarify\":\"short question\",\"options\":[valid commands]} with 1-4 options.",
			"Otherwise return {\"command\":<command>} with exactly one of these shapes:",
			"{\"kind\":\"close_crossing\",\"target\":\"<crossing id>\",\"durationTicks\":100..1800}",
			"{\"kind\":\"cut_power\",\"source\":\"solar\"|\"firm\",\"pct\":10..100,\"durationTicks\":>=1}",
			"{\"kind\":\"slow_machine\",\"target\":\"<machine id>\",\"factor\":2..4,\"durationTicks\":>=1}",
			"{\"kind\":\"slow_loaded_units\",\"factor\":2..4,\"durationTicks\":>=1}",
			"{\"kind\":\"add_units\",\"count\":1..6}",
			`10 ticks = 1 second. Scenario: ${splitRiverScenario.id}.`,
			`Valid crossings: ${request.validTargets.crossings.join(", ") || "(none)"}.`,
			`Valid machines: ${request.validTargets.machines.join(", ") || "(none)"}.`
		].join("\n"),
		user: [
			`Player text: ${JSON.stringify(request.text)}`,
			`Selected entity: ${JSON.stringify(request.selectedEntity ?? null)}`,
			`Valid targets: ${JSON.stringify(request.validTargets)}`,
			previousError === null ? "" : `Previous answer was rejected: ${previousError}`
		].filter((line) => line.length > 0).join("\n")
	};
}
function extractJsonObject(text) {
	const trimmed = text.trim();
	const fence = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/);
	const candidate = fence !== null ? fence[1].trim() : trimmed;
	const start = candidate.indexOf("{");
	const end = candidate.lastIndexOf("}");
	if (start < 0 || end <= start) return null;
	try {
		return JSON.parse(candidate.slice(start, end + 1));
	} catch {
		return null;
	}
}
function validateModelResponse(raw, request) {
	if (raw !== null && typeof raw === "object" && "kind" in raw) {
		const parsed = PlayerCommandSchema.safeParse(raw);
		if (parsed.success && isAllowedCommand(parsed.data, request)) return { command: parsed.data };
		return "command is invalid or uses an unknown target";
	}
	const parsed = CommandModelResponseSchema.safeParse(raw);
	if (!parsed.success) return "response does not match the command schema";
	if ("command" in parsed.data) {
		if (!isAllowedCommand(parsed.data.command, request)) return "command uses an unknown target";
		return { command: parsed.data.command };
	}
	const options = parsed.data.options.filter((option) => isAllowedCommand(option, request));
	if (options.length === 0) return "clarify options are invalid";
	return {
		clarify: parsed.data.clarify,
		options
	};
}
async function callLiveCommand(env, request, signal) {
	const key = (env.FIREWORKS_API_KEY ?? "").trim();
	if (key.length === 0) throw new Error("FIREWORKS_API_KEY is not set");
	const model = (env.MODEL_RUNTIME ?? "auto").trim() || "auto";
	const reasoningEffort = (env.REASONING_EFFORT ?? "none").trim();
	const usage = {
		prompt: 0,
		completion: 0
	};
	let previousError = null;
	let attempts = 0;
	for (let attempt = 1; attempt <= 2; attempt++) {
		attempts = attempt;
		const { system, user } = buildCommandPrompt(request, previousError);
		const body = {
			model,
			stream: false,
			temperature: 0,
			max_tokens: MAX_TOKENS$1,
			messages: [{
				role: "system",
				content: system
			}, {
				role: "user",
				content: user
			}]
		};
		if (reasoningEffort.length > 0) body.reasoning_effort = reasoningEffort;
		try {
			const response = await fetch(ENDPOINT$1, {
				method: "POST",
				signal,
				headers: {
					Authorization: `Bearer ${key}`,
					"Content-Type": "application/json"
				},
				body: JSON.stringify(body)
			});
			if (!response.ok) {
				previousError = `model status ${response.status}`;
				continue;
			}
			const json = await response.json();
			usage.prompt += json.usage?.prompt_tokens ?? 0;
			usage.completion += json.usage?.completion_tokens ?? 0;
			const raw = extractJsonObject(json.choices?.[0]?.message?.content ?? "");
			if (raw === null) {
				previousError = "response was not valid JSON";
				continue;
			}
			const validated = validateModelResponse(raw, request);
			if (typeof validated === "string") {
				previousError = validated;
				continue;
			}
			return {
				response: validated,
				usage,
				attempts
			};
		} catch (error) {
			previousError = error instanceof Error ? error.message : String(error);
		}
	}
	return {
		response: clarifyResponse(request, "I could not parse a valid command. Pick one of these:"),
		usage,
		attempts
	};
}
// src/contracts/static-check.ts
/**
* Rules X2 and X3 of docs/08 §5: length/shape and banned-word static checks
* for controller source. Pure; never evaluates source.
*/
var MAX_SOURCE_LENGTH = 8e3;
var BANNED_RE = new RegExp(`\\b(?:${[
	"eval",
	"Function",
	"constructor",
	"prototype",
	"__proto__",
	"import",
	"require",
	"globalThis",
	"self",
	"window",
	"document",
	"fetch",
	"XMLHttpRequest",
	"WebSocket",
	"Worker",
	"postMessage",
	"setTimeout",
	"setInterval",
	"Date",
	"performance",
	"crypto",
	"random",
	"async",
	"await",
	"while",
	"do",
	"new",
	"this"
].join("|")})\\b`, "g");
function staticCheck(source) {
	if (source.length > 8e3) return {
		ok: false,
		reason: `source exceeds ${MAX_SOURCE_LENGTH} characters`
	};
	if (source.indexOf("`") >= 0) return {
		ok: false,
		reason: "banned: template literal"
	};
	const code = stripCommentsAndStrings(source);
	BANNED_RE.lastIndex = 0;
	const banned = BANNED_RE.exec(code);
	if (banned !== null) return {
		ok: false,
		reason: `banned word: ${banned[0]}`
	};
	const shapeError = checkDecideShape(code);
	if (shapeError !== null) return {
		ok: false,
		reason: shapeError
	};
	return { ok: true };
}
/** Replace comments and string literals with spaces (keeping newlines). */
function stripCommentsAndStrings(source) {
	let out = "";
	let i = 0;
	while (i < source.length) {
		const ch = source[i];
		const next = source[i + 1];
		if (ch === "/" && next === "/") {
			out += "  ";
			i += 2;
			while (i < source.length && source[i] !== "\n") {
				out += " ";
				i += 1;
			}
			continue;
		}
		if (ch === "/" && next === "*") {
			out += "  ";
			i += 2;
			while (i < source.length && !(source[i] === "*" && source[i + 1] === "/")) {
				out += source[i] === "\n" ? "\n" : " ";
				i += 1;
			}
			if (i < source.length) {
				out += "  ";
				i += 2;
			}
			continue;
		}
		if (ch === "\"" || ch === "'" || ch === "`") {
			const quote = ch;
			out += " ";
			i += 1;
			while (i < source.length) {
				const current = source[i];
				if (current === "\\") {
					out += " ";
					i += 1;
					if (i < source.length) {
						out += source[i] === "\n" ? "\n" : " ";
						i += 1;
					}
					continue;
				}
				out += current === "\n" ? "\n" : " ";
				i += 1;
				if (current === quote) break;
			}
			continue;
		}
		out += ch;
		i += 1;
	}
	return out;
}
function checkDecideShape(code) {
	if ((code.match(/\bfunction\s+decide\s*\(/g) ?? []).length !== 1) return "expected exactly one function decide(obs)";
	let i = skipWhitespace(code, 0);
	if (!matchWord(code, i, "function")) return "expected exactly one top-level function decide(obs)";
	i = skipWhitespace(code, i + 8);
	if (!matchWord(code, i, "decide")) return "expected exactly one top-level function decide(obs)";
	i = skipWhitespace(code, i + 6);
	if (code[i] !== "(") return "expected function decide(obs)";
	i = skipWhitespace(code, i + 1);
	if (!matchWord(code, i, "obs")) return "function decide must take only obs";
	i = skipWhitespace(code, i + 3);
	if (code[i] !== ")") return "function decide must take only obs";
	i = skipWhitespace(code, i + 1);
	if (code[i] !== "{") return "expected function decide(obs) body";
	i += 1;
	let depth = 1;
	while (i < code.length && depth > 0) {
		if (code[i] === "{") depth += 1;
		else if (code[i] === "}") depth -= 1;
		i += 1;
	}
	if (depth !== 0) return "unterminated function decide(obs)";
	i = skipWhitespace(code, i);
	if (i < code.length) return "unexpected top-level statement";
	return null;
}
function skipWhitespace(code, start) {
	let i = start;
	while (i < code.length && isWhitespace(code[i])) i += 1;
	return i;
}
function isWhitespace(ch) {
	return ch === " " || ch === "	" || ch === "\n" || ch === "\r" || ch === "\f" || ch === "\v";
}
function isIdentifierChar(ch) {
	return ch >= "a" && ch <= "z" || ch >= "A" && ch <= "Z" || ch >= "0" && ch <= "9" || ch === "_" || ch === "$";
}
function matchWord(code, index, word) {
	if (!code.startsWith(word, index)) return false;
	const before = index > 0 ? code[index - 1] : "";
	const after = code[index + word.length] ?? "";
	if (before !== "" && isIdentifierChar(before)) return false;
	if (after !== "" && isIdentifierChar(after)) return false;
	return true;
}
// server/extract.ts
/**
* Take the first fenced code block from model output (anything else ignored)
* and read the DIAGNOSIS/EXPECT header comments (docs/08 §6).
*/
function extractProposal(text) {
	const match = text.match(/```[^\n]*\r?\n([\s\S]*?)```/);
	if (match === null) return {
		ok: false,
		reason: "no_code"
	};
	const code = match[1].replace(/\r\n/g, "\n").trim();
	const lines = code.split("\n");
	let diagnosis = "";
	let expect = "";
	const scanLines = Math.min(lines.length, 5);
	for (let i = 0; i < scanLines; i++) {
		const line = lines[i].trim();
		const diagnosisMatch = line.match(/^\/\/\s*DIAGNOSIS:\s*(.*)$/);
		if (diagnosisMatch !== null) diagnosis = diagnosisMatch[1].trim();
		const expectMatch = line.match(/^\/\/\s*EXPECT:\s*(.*)$/);
		if (expectMatch !== null) expect = expectMatch[1].trim();
	}
	return {
		ok: true,
		proposal: {
			code,
			diagnosis: diagnosis.slice(0, 200),
			expect: expect.slice(0, 120)
		}
	};
}
// server/prompt.ts
var VARIANT_LINES = [
	"Improve the parent for the current disruption.",
	"Fix the single worst bottleneck in the diagnostics.",
	"Try a different approach from the parent."
];
var CONTROLLER_DIR = new URL("./fixtures/controllers/", import.meta.url);
var BANNED_WORDS = [
	"eval",
	"Function",
	"constructor",
	"prototype",
	"__proto__",
	"import",
	"require",
	"globalThis",
	"self",
	"window",
	"document",
	"fetch",
	"XMLHttpRequest",
	"WebSocket",
	"Worker",
	"postMessage",
	"setTimeout",
	"setInterval",
	"Date",
	"performance",
	"crypto",
	"random",
	"async",
	"await",
	"while",
	"do",
	"new",
	"this"
];
var FACTORY_RULES = [
	"Return one plain JS top-level function decide(obs) { ... }; no imports, classes or other top-level statements.",
	"Pure function of obs: same obs in, same result out; no hidden state.",
	"Called every 10 ticks; returned Settings/partial stays in force until the next call.",
	"Only Settings may be chosen: lanes, powerOrder, backup, routing, avoid.",
	"Throw or invalid result = fault; previous settings stay and controllerFaults increases.",
	"lanes: integer weight 0-10; minUnits >= 0; sum(minUnits) <= fleet.",
	"backup runs iff enabled and batteryPct >= minBatteryPct (0-100); it draws extra power.",
	"powerOrder: earlier machines powered first; missing machines appended in scenario order.",
	"routing: \"shortest\" or \"least_congested\"; avoid lists crossing ids to add route cost.",
	"Controller cannot move units, create items, change time or edit state.",
	"Source <= 8000 chars; no backticks/template literals.",
	"Banned words below are rejected as whole words after stripping comments/strings.",
	"Output exactly one ```js block; first two lines are // DIAGNOSIS: ... and // EXPECT: ....",
	"DIAGNOSIS <= 200 chars, EXPECT <= 120 chars; anything outside the first block is ignored.",
	"Keep reasoning brief; return the fenced js block. No block is rejected as no_code."
];
function buildSystemPrompt(scenario) {
	const machines = scenario.machines.map((machine) => {
		const inputs = machine.inputs.length === 0 ? "-" : machine.inputs.map((input) => `${input.qty} ${input.item}`).join(" + ");
		const outputs = machine.outputs.length === 0 ? "-" : machine.outputs.map((output) => `${output.qty} ${output.item}`).join(" + ");
		return `| ${machine.id} | ${machine.kind} | ${machine.node} | ${machine.cycleTicks} | ${inputs} -> ${outputs} | ${machine.draw} | ${machine.bufferCap} | ${machine.serviceTicks} | ${machine.startsEnabled ? "yes" : "no"} |`;
	}).join("\n");
	const lanes = scenario.lanes.map((lane) => {
		const from = scenario.machines.find((machine) => machine.id === lane.from);
		const to = scenario.machines.find((machine) => machine.id === lane.to);
		const travel = from !== void 0 && to !== void 0 ? String(shortestTravelTicks(scenario, from.node, to.node)) : "-";
		return `| ${lane.id} | ${lane.item} | ${lane.from} -> ${lane.to} | ${travel} |`;
	}).join("\n");
	const crossings = scenario.crossings.map((crossing) => `| ${crossing.id} | ${crossing.edges.join(", ")} |`).join("\n");
	const sensors = scenarioSensors(scenario).join(", ");
	const defaultExample = fixtureSource("default.js");
	const congestionExample = fixtureSource("congestion.js");
	const backupExample = fixtureSource("backup_guard.js");
	return [
		"You are writing one controller function for the ENTROPY factory simulation. Respond with only the required fenced js block and keep internal reasoning brief.",
		"",
		"Factory rules:",
		...FACTORY_RULES.map((rule, index) => `${index + 1}. ${rule}`),
		"",
		`Scenario: ${scenario.id} (version ${scenario.version})`,
		`Fleet: ${scenario.fleet.haulers} haulers, cargoCap ${scenario.fleet.cargoCap}, startNode ${scenario.fleet.startNode}`,
		`Power (tenths per tick / tenths): firm ${scenario.power.firm}, solar ${scenario.power.solar}, batteryCap ${scenario.power.batteryCap}`,
		`Day: lengthTicks ${scenario.day.lengthTicks}, lightTicks ${scenario.day.lightTicks} (10 ticks = 1 second)`,
		`Limits: maxRules ${scenario.limits.maxRules}, maxConds ${scenario.limits.maxConds}, cooldownTicks ${scenario.limits.cooldownTicks}`,
		"",
		"Recipe table (per cycle; draw is tenths per tick while running):",
		"| machine | kind | node | cycle | inputs -> outputs | draw | buffer | service | starts |",
		"|---|---|---|---|---|---|---|---|---|",
		machines,
		"",
		"Lane table (travelTicks is the plain shortest route between machine nodes):",
		"| lane | item | from -> to | travelTicks |",
		"|---|---|---|---|",
		lanes,
		"",
		"Crossings:",
		"| crossing | edges |",
		"|---|---|",
		crossings,
		"",
		`Sensors available in obs: ${sensors}`,
		"",
		"Obs type (built by observe; deep-frozen; keys in scenario order):",
		"type Obs = {",
		"  tick: number; isDay: boolean; ticksToDusk: number; ticksToDawn: number;",
		"  batteryPct: number; fleet: number; idleUnits: number;",
		"  crossings: Record<string, { open: boolean; queue: number; reopensIn: number }>;",
		"  machines: Record<string, { status: string; enabled: boolean; in: Record<string, number>; out: Record<string, number> }>;",
		"  lanes: Record<string, { units: number; ready: number; travelTicks: number }>;",
		"  effects: { kind: string; target: string | null; remainingTicks: number }[];",
		"  last: Settings;",
		"};",
		"",
		"Settings type (full; partial objects are allowed and merged over scenario defaults):",
		"type Settings = {",
		"  lanes: { lane: string; weight: number; minUnits: number }[];",
		"  powerOrder: string[];",
		"  backup: { enabled: boolean; minBatteryPct: number };",
		"  routing: \"shortest\" | \"least_congested\";",
		"  avoid: string[];",
		"};",
		"",
		`Banned words (whole words after stripping comments and strings): ${BANNED_WORDS.join(" ")}`,
		"Backticks/template literals are rejected.",
		"",
		"Required output format: one ```js fenced block. Inside it, the first two lines must be:",
		"// DIAGNOSIS: <at most 200 characters>",
		"// EXPECT: <at most 120 characters>",
		"Then the function decide(obs). Anything outside the first fenced block is ignored; no block is rejected as no_code.",
		"",
		"Example controller: default.js",
		"```js",
		defaultExample,
		"```",
		"",
		"Example controller: congestion.js",
		"```js",
		congestionExample,
		"```",
		"",
		"Example controller: backup_guard.js",
		"```js",
		backupExample,
		"```"
	].join("\n");
}
function buildUserPrompt(options) {
	const parent = options.parentSource === null || options.parentSource.trim().length === 0 ? "(no parent controller yet)" : options.parentSource.trim();
	const rejected = options.briefing.rejected.length === 0 ? "(none)" : options.briefing.rejected.map((entry) => `- ${entry.name}: ${entry.reason}`).join("\n");
	return [
		"Briefing:",
		JSON.stringify(options.briefing),
		"",
		"Parent controller source:",
		"```js",
		parent,
		"```",
		"",
		"Rejected candidates:",
		rejected,
		"",
		VARIANT_LINES[options.variant - 1]
	].join("\n");
}
function fixtureSource(name) {
	try {
		return readFileSync(new URL(name, CONTROLLER_DIR), "utf8").trim();
	} catch {
		try {
			return readFileSync(new URL(`../server/fixtures/controllers/${name}`, import.meta.url), "utf8").trim();
		} catch {
			return readFileSync(`${process.cwd()}/server/fixtures/controllers/${name}`, "utf8").trim();
		}
	}
}
function scenarioSensors(scenario) {
	const sensors = [
		"battery_pct",
		"is_day",
		"idle_units"
	];
	for (let c = 0; c < scenario.crossings.length; c++) {
		const id = scenario.crossings[c].id;
		sensors.push(`open.${id}`, `queue.${id}`);
	}
	for (let m = 0; m < scenario.machines.length; m++) {
		const machine = scenario.machines[m];
		for (let i = 0; i < machine.inputs.length; i++) sensors.push(`in.${machine.id}.${machine.inputs[i].item}`);
		for (let i = 0; i < machine.outputs.length; i++) sensors.push(`out.${machine.id}.${machine.outputs[i].item}`);
	}
	return sensors;
}
function shortestTravelTicks(scenario, from, to) {
	const nodeIds = scenario.nodes.map((node) => node.id);
	const start = nodeIds.indexOf(from);
	const target = nodeIds.indexOf(to);
	if (start < 0 || target < 0) return -1;
	const dist = nodeIds.map(() => Number.MAX_SAFE_INTEGER);
	const visited = nodeIds.map(() => false);
	dist[start] = 0;
	for (let step = 0; step < nodeIds.length; step++) {
		let current = -1;
		let best = Number.MAX_SAFE_INTEGER;
		for (let i = 0; i < nodeIds.length; i++) if (!visited[i] && dist[i] < best) {
			best = dist[i];
			current = i;
		}
		if (current < 0) break;
		visited[current] = true;
		const nodeId = nodeIds[current];
		for (let e = 0; e < scenario.edges.length; e++) {
			const edge = scenario.edges[e];
			if (edge.from !== nodeId) continue;
			const next = nodeIds.indexOf(edge.to);
			if (next < 0 || visited[next]) continue;
			const candidate = dist[current] + edge.lengthTicks;
			if (candidate < dist[next]) dist[next] = candidate;
		}
	}
	return dist[target] === Number.MAX_SAFE_INTEGER ? -1 : dist[target];
}
var MAX_TOKENS = 8e3;
var TEMPERATURE = .8;
var ENDPOINT = "https://api.fireworks.ai/inference/v1/chat/completions";
var ActiveEffectSchema = z.strictObject({
	kind: z.string(),
	target: z.string().nullable(),
	remainingTicks: z.int().min(0)
});
var BriefingRequestSchema = z.strictObject({
	scenarioId: z.string().min(1),
	tick: z.int().min(0),
	horizonTicks: z.int().min(1),
	activeEffects: z.array(ActiveEffectSchema),
	sensors: z.record(z.string(), z.number()),
	referenceExports: z.number(),
	incumbent: z.strictObject({
		controller: z.unknown(),
		rollout: z.unknown()
	}),
	best: z.union([z.strictObject({
		controller: z.unknown(),
		rollout: z.unknown()
	}), z.null()]),
	rejected: z.array(z.strictObject({
		name: z.string().max(200),
		reason: z.string().max(200)
	})).max(3)
});
var ProposeRequestSchema = z.strictObject({
	briefing: BriefingRequestSchema,
	parentSource: z.union([z.string().max(8e3).refine((code) => staticCheck(code).ok, { message: "invalid parentSource" }), z.null()]).optional(),
	variant: z.union([
		z.literal(1),
		z.literal(2),
		z.literal(3)
	]).optional(),
	n: z.int().min(1).max(3).optional()
});
function filterProposalsByStaticCheck(result) {
	const proposals = [];
	const rejected = [];
	for (const proposal of result.proposals) {
		const check = staticCheck(proposal.code);
		if (check.ok) proposals.push(proposal);
		else rejected.push({ rejected: check.reason });
	}
	return {
		result: {
			...result,
			proposals
		},
		rejected
	};
}
function scenarioFor(id) {
	return id === splitRiverScenario.id ? splitRiverScenario : null;
}
async function callLivePropose(env, request, signal) {
	const key = (env.FIREWORKS_API_KEY ?? "").trim();
	if (key.length === 0) throw new Error("FIREWORKS_API_KEY is not set");
	const briefing = request.briefing;
	const scenario = scenarioFor(briefing.scenarioId);
	if (scenario === null) throw new Error("unknown scenario");
	const system = buildSystemPrompt(scenario);
	const parentSource = request.parentSource !== void 0 ? request.parentSource : deriveParentSource(briefing);
	const n = request.n ?? 1;
	const baseVariant = request.variant ?? 1;
	const model = (env.MODEL_RUNTIME ?? "auto").trim() || "auto";
	const reasoningEffort = (env.REASONING_EFFORT ?? "none").trim();
	const calls = [];
	for (let i = 0; i < n; i++) {
		const user = buildUserPrompt({
			briefing,
			parentSource,
			variant: (baseVariant - 1 + i) % 3 + 1
		});
		calls.push(callModelStream(key, model, system, user, reasoningEffort, signal));
	}
	const results = await Promise.all(calls);
	const proposals = [];
	let servedModel = model;
	let ttftMs = Number.POSITIVE_INFINITY;
	let latencyMs = 0;
	const usage = {
		prompt: 0,
		cached: 0,
		completion: 0
	};
	for (const result of results) {
		if (result.model !== "" && result.model !== "auto") servedModel = result.model;
		if (result.ttftMs < ttftMs) ttftMs = result.ttftMs;
		if (result.latencyMs > latencyMs) latencyMs = result.latencyMs;
		usage.prompt += result.usage.prompt;
		usage.cached += result.usage.cached;
		usage.completion += result.usage.completion;
		const extracted = extractProposal(result.text);
		if (extracted.ok) proposals.push(extracted.proposal);
	}
	return {
		proposals,
		provider: "live",
		model: servedModel,
		ttftMs: Number.isFinite(ttftMs) ? ttftMs : 0,
		latencyMs,
		usage
	};
}
function deriveParentSource(briefing) {
	if (briefing.best?.controller.kind === "code") return briefing.best.controller.code;
	if (briefing.incumbent.controller.kind === "code") return briefing.incumbent.controller.code;
	return null;
}
async function callModelStream(key, model, system, user, reasoningEffort, signal) {
	const started = performance.now();
	const requestBody = {
		model,
		stream: true,
		stream_options: { include_usage: true },
		temperature: TEMPERATURE,
		max_tokens: MAX_TOKENS,
		messages: [{
			role: "system",
			content: system
		}, {
			role: "user",
			content: user
		}]
	};
	if (reasoningEffort.length > 0) requestBody.reasoning_effort = reasoningEffort;
	const response = await fetch(ENDPOINT, {
		method: "POST",
		signal,
		headers: {
			Authorization: `Bearer ${key}`,
			"Content-Type": "application/json"
		},
		body: JSON.stringify(requestBody)
	});
	if (!response.ok) throw new Error(`model status ${response.status}`);
	const reader = response.body?.getReader();
	if (reader === void 0) throw new Error("model response has no body");
	let servedModel = model;
	let ttftMs = null;
	let text = "";
	const usageBox = { value: null };
	const decoder = new TextDecoder();
	let buffer = "";
	const handleLine = (rawLine) => {
		const line = rawLine.trim();
		if (!line.startsWith("data:")) return;
		const payload = line.slice(5).trim();
		if (payload === "[DONE]" || payload.length === 0) return;
		let chunk;
		try {
			chunk = JSON.parse(payload);
		} catch {
			return;
		}
		if (chunk.error?.message) throw new Error(chunk.error.message);
		if (chunk.model && chunk.model !== "auto") servedModel = chunk.model;
		const delta = chunk.choices?.[0]?.delta;
		const content = typeof delta?.content === "string" ? delta.content : "";
		const reasoning = typeof delta?.reasoning_content === "string" ? delta.reasoning_content : "";
		if (ttftMs === null && (content.length > 0 || reasoning.length > 0)) ttftMs = performance.now() - started;
		if (content.length > 0) text += content;
		if (chunk.usage) usageBox.value = chunk.usage;
	};
	while (true) {
		const { value, done } = await reader.read();
		if (done) break;
		buffer += decoder.decode(value, { stream: true });
		let newline = buffer.indexOf("\n");
		while (newline >= 0) {
			handleLine(buffer.slice(0, newline));
			buffer = buffer.slice(newline + 1);
			newline = buffer.indexOf("\n");
		}
	}
	buffer += decoder.decode();
	if (buffer.length > 0) handleLine(buffer);
	const latencyMs = performance.now() - started;
	const usage = usageBox.value;
	return {
		text,
		model: servedModel,
		ttftMs: ttftMs ?? latencyMs,
		latencyMs,
		usage: {
			prompt: usage?.prompt_tokens ?? 0,
			cached: usage?.prompt_tokens_details?.cached_tokens ?? 0,
			completion: usage?.completion_tokens ?? 0
		}
	};
}
function baseAudioType(contentType) {
	return (contentType.split(";")[0] ?? "").trim().toLowerCase();
}
function isSupportedAudioType(contentType) {
	if (typeof contentType !== "string") return false;
	const type = baseAudioType(contentType);
	return type === "audio/webm" || type === "audio/wav" || type === "audio/x-wav" || type === "audio/wave" || type === "audio/ogg";
}
function extensionFor(type) {
	if (type === "audio/webm") return "webm";
	if (type === "audio/ogg") return "ogg";
	return "wav";
}
async function callLiveTranscribe(env, audio, contentType, signal) {
	const key = (env.FIREWORKS_API_KEY ?? "").trim();
	if (key.length === 0) throw new Error("FIREWORKS_API_KEY is not set");
	const base = (env.AUDIO_BASE_URL ?? "https://audio-turbo.us-virginia-1.direct.fireworks.ai").replace(/\/+$/, "");
	const endpoint = base.endsWith("/v1") ? `${base}/audio/transcriptions` : `${base}/v1/audio/transcriptions`;
	const type = baseAudioType(contentType);
	const form = new FormData();
	form.append("file", new Blob([audio.slice().buffer], { type }), `command.${extensionFor(type)}`);
	form.append("model", env.AUDIO_MODEL ?? "whisper-v3-turbo");
	const response = await fetch(endpoint, {
		method: "POST",
		signal,
		headers: { Authorization: `Bearer ${key}` },
		body: form
	});
	if (!response.ok) throw new Error(`audio status ${response.status}`);
	const json = await response.json();
	if (typeof json.text !== "string") throw new Error("audio response missing text");
	return json.text.trim();
}
// server/app.ts
function parseDailyBudget(value) {
	if (value === void 0) return 3191400;
	const parsed = Number.parseInt(value, 10);
	return Number.isFinite(parsed) && parsed >= 0 ? parsed : 3191400;
}
function clientIp(c, env) {
	if ((env.TRUST_PROXY ?? "").trim() === "1") {
		const forwarded = c.req.header("x-forwarded-for");
		if (forwarded !== void 0 && forwarded.trim().length > 0) return forwarded.split(",")[0].trim();
		const realIp = c.req.header("x-real-ip");
		if (realIp !== void 0 && realIp.trim().length > 0) return realIp.trim();
	}
	const remote = c.env?.incoming?.socket?.remoteAddress;
	if (remote !== void 0 && remote.length > 0) return remote;
	return "local";
}
function resolveProvider(env) {
	const key = (env.FIREWORKS_API_KEY ?? "").trim();
	if ((env.PROVIDER_DEFAULT ?? "fixture").trim().toLowerCase() === "fixture" || key.length === 0) return "fixture";
	return "live";
}
function isWorkerScriptPath(pathname) {
	return /\/assets\/[^/]*\.worker[^/]*\.js$/.test(pathname);
}
function createApp(options = {}) {
	const env = options.env ?? {};
	const distDir = options.distDir ?? "./dist";
	const now = options.now ?? (() => Date.now());
	const limits = createLimits({ dailyTokenBudget: parseDailyBudget(env.DAILY_TOKEN_BUDGET) });
	const app = new Hono();
	const fixtureProvider = new FixtureProvider();
	app.use("*", async (c, next) => {
		await next();
		if (isWorkerScriptPath(new URL(c.req.url).pathname)) {
			const headers = new Headers(c.res.headers);
			headers.set("Content-Security-Policy", "connect-src 'none'");
			c.res = new Response(c.res.body, {
				status: c.res.status,
				statusText: c.res.statusText,
				headers
			});
		}
	});
	app.get("/api/health", (c) => c.json({
		ok: true,
		provider: resolveProvider(env)
	}));
	app.post("/api/command", async (c) => {
		const raw = await c.req.text();
		if (new TextEncoder().encode(raw).length > 16384) return c.json({ error: "body_too_large" }, 413);
		let json;
		try {
			json = JSON.parse(raw);
		} catch {
			return c.json({ error: "invalid_json" }, 400);
		}
		const parsed = CommandRequestSchema.safeParse(json);
		if (!parsed.success) return c.json({ error: "invalid_body" }, 400);
		const request = parsed.data;
		if (resolveProvider(env) === "fixture") return c.json(parseFixtureCommand(request));
		if (!limits.allowRequest(clientIp(c, env), now()) || !limits.canSpend(now())) return c.json({
			clarify: "Command model is unavailable right now. Pick one of these:",
			options: clarifyOptions(request)
		});
		try {
			const result = await callLiveCommand(env, request, c.req.raw.signal);
			limits.recordTokens(result.usage.prompt + result.usage.completion, now());
			return c.json(result.response);
		} catch {
			return c.json({
				clarify: "Command model is unavailable right now. Pick one of these:",
				options: clarifyOptions(request)
			});
		}
	});
	app.post("/api/transcribe", async (c) => {
		const contentType = c.req.header("content-type") ?? "";
		if (!isSupportedAudioType(contentType)) return c.json({ error: "unsupported_audio" }, 415);
		const lengthHeader = c.req.header("content-length");
		if (lengthHeader !== void 0) {
			const declared = Number.parseInt(lengthHeader, 10);
			if (Number.isFinite(declared) && declared > 2097152) return c.json({ error: "body_too_large" }, 413);
		}
		const body = await c.req.arrayBuffer();
		if (body.byteLength === 0) return c.json({ error: "empty_audio" }, 400);
		if (body.byteLength > 2097152) return c.json({ error: "body_too_large" }, 413);
		if (resolveProvider(env) === "fixture") return c.json({ error: "voice_unavailable" }, 503);
		if (!limits.allowRequest(clientIp(c, env), now()) || !limits.canSpend(now())) return c.json({ error: "voice_unavailable" }, 503);
		try {
			const text = await callLiveTranscribe(env, new Uint8Array(body), contentType, c.req.raw.signal);
			return c.json({ text });
		} catch {
			return c.json({ error: "transcription_failed" }, 502);
		}
	});
	app.post("/api/propose", async (c) => {
		const raw = await c.req.text();
		if (new TextEncoder().encode(raw).length > 16384) return c.json({ error: "body_too_large" }, 413);
		let json;
		try {
			json = JSON.parse(raw);
		} catch {
			return c.json({ error: "invalid_json" }, 400);
		}
		const parsed = ProposeRequestSchema.safeParse(json);
		if (!parsed.success) return c.json({ error: "invalid_body" }, 400);
		const request = parsed.data;
		const briefing = request.briefing;
		const n = request.n ?? 1;
		const signal = c.req.raw.signal;
		if (!limits.allowRequest(clientIp(c, env), now())) {
			const filtered = filterProposalsByStaticCheck(await fixtureProvider.propose(briefing, n, signal));
			return c.json({
				...filtered.result,
				rejected: filtered.rejected,
				fallback: "rate_limit"
			});
		}
		if (resolveProvider(env) === "fixture") {
			const filtered = filterProposalsByStaticCheck(await fixtureProvider.propose(briefing, n, signal));
			return c.json({
				...filtered.result,
				rejected: filtered.rejected,
				fallback: null
			});
		}
		if (scenarioFor(request.briefing.scenarioId) === null) return c.json({ error: "unknown_scenario" }, 400);
		if (!limits.canSpend(now())) {
			const filtered = filterProposalsByStaticCheck(await fixtureProvider.propose(briefing, n, signal));
			return c.json({
				...filtered.result,
				rejected: filtered.rejected,
				fallback: "budget"
			});
		}
		try {
			const result = await callLivePropose(env, request, signal);
			limits.recordTokens(result.usage.prompt + result.usage.completion, now());
			const filtered = filterProposalsByStaticCheck(result);
			return c.json({
				...filtered.result,
				rejected: filtered.rejected,
				fallback: null
			});
		} catch {
			return c.json({ error: "model_error" }, 502);
		}
	});
	if (options.serveStatic !== false && existsSync(distDir)) app.use("/*", serveStatic({ root: distDir }));
	return app;
}
var app = createApp({
	env: process.env,
	serveStatic: false
});
var vercel_entry_default = getRequestListener(app.fetch);
export { vercel_entry_default as default };
