import { readFile } from "node:fs/promises";
import { join } from "node:path";
import type { ClassifierAnswer } from "@earendil-works/pi-ai";
import { type ExtensionAPI, getAgentDir, parseFrontmatter } from "@earendil-works/pi-coding-agent";
import { Type } from "typebox";

export const RULES_PATH = join(getAgentDir(), "agents", "decision-reviewer.rules.yaml");

type Rule =
	| { type: "bool"; instructions: string; criteria: { true: string; false: string }; violation: boolean }
	| { type: "choice"; instructions: string; criteria: Record<string, string>; violation?: string[] };

interface Rules {
	model: { provider: string; id: string };
	threshold: number;
	rules: Record<string, Rule>;
}

export interface Verdict {
	ref: string;
	/** `violation`, `clean`, `uncertain`, `too_large`, or the chosen label of a rule without `violation`. */
	verdict: string;
	/** p(violation) for rules with `violation`, else the decision model's confidence in `label`. */
	p?: number;
	label?: string;
}

const isText = (value: unknown) => typeof value === "string" && value.trim() !== "";

export function parseRules(text: string): Rules {
	// Pi maps no `yaml` import for extensions; parseFrontmatter runs its bundled YAML parser.
	const doc = parseFrontmatter(`---\n${text}\n---\n`).frontmatter as any;
	const bad = (why: string) => new Error(`Invalid ${RULES_PATH}: ${why}`);
	if (!isText(doc.model?.provider) || !isText(doc.model?.id)) throw bad("model needs provider and id");
	if (typeof doc.threshold !== "number" || !(doc.threshold > 0.5 && doc.threshold <= 1)) {
		throw bad("threshold must be above 0.5 and at most 1");
	}
	if (!doc.rules || typeof doc.rules !== "object" || Array.isArray(doc.rules) || Object.keys(doc.rules).length === 0) throw bad("no rules");
	for (const [id, rule] of Object.entries<any>(doc.rules)) {
		if (!rule?.criteria || typeof rule.criteria !== "object" || Array.isArray(rule.criteria)) throw bad(`${id} needs a criteria map`);
		const labels = Object.keys(rule.criteria);
		if (!isText(rule.instructions) || labels.length < 2 || !labels.every((label) => isText(rule.criteria[label]))) {
			throw bad(`${id} needs instructions and at least two described criteria`);
		}
		if (rule.type === "bool") {
			if (labels.sort().join() !== "false,true" || typeof rule.violation !== "boolean") {
				throw bad(`${id} needs criteria true and false, and violation true or false`);
			}
		} else if (rule.type === "choice") {
			const violation = rule.violation;
			if (violation !== undefined && !(Array.isArray(violation) && violation.length > 0 && violation.every((label: string) => labels.includes(label)))) {
				throw bad(`${id} violation must list some of its criteria labels`);
			}
		} else {
			throw bad(`${id} type must be bool or choice`);
		}
	}
	return doc;
}

function share(p: number, threshold: number) {
	return p + Number.EPSILON >= threshold ? "violation" : 1 - p + Number.EPSILON >= threshold ? "clean" : "uncertain";
}

export function judge(rule: Rule, answer: ClassifierAnswer | undefined, threshold: number): Omit<Verdict, "ref"> {
	const valid = (p: unknown) => typeof p === "number" && p >= 0 && p <= 1;
	if (rule.type === "bool") {
		if (answer?.type !== "bool" || !valid(answer.probability)) throw new Error(`Decision model failed: invalid answer ${JSON.stringify(answer)}`);
		const p = rule.violation ? answer.probability : 1 - answer.probability;
		return { verdict: share(p, threshold), p };
	}
	if (answer?.type !== "choice" || !Object.hasOwn(rule.criteria, answer.choice) || !valid(answer.confidence) ||
		!Object.keys(rule.criteria).every((label) => valid(answer.probabilities?.[label]))) {
		throw new Error(`Decision model failed: invalid answer ${JSON.stringify(answer)}`);
	}
	if (!rule.violation) return { verdict: answer.confidence >= threshold ? answer.choice : "uncertain", p: answer.confidence, label: answer.choice };
	const p = rule.violation.reduce((sum, label) => sum + answer.probabilities[label], 0);
	if (!valid(p)) throw new Error("Decision model failed: invalid violation probability");
	return { verdict: share(p, threshold), p, label: answer.choice };
}

export default function (pi: ExtensionAPI) {
	pi.registerTool({
		name: "rule_check",
		label: "Rule check",
		description: `Judge review items against one fixed review rule with the decision model named in ${RULES_PATH}; that file lists the rule IDs and what each item should contain. Returns one verdict per item: violation, clean, uncertain, too_large (split the item and check again), or a label for rules that classify. Fails with "Decision model failed" or "Decision model unavailable" when the decision model cannot answer.`,
		promptSnippet: "Judge review items against a fixed review rule with the local decision model",
		parameters: Type.Object({
			rule: Type.String({ description: "Rule ID from the rules file, such as comment.allowed" }),
			items: Type.Array(
				Type.Object({
					ref: Type.String({ description: "path:line, or a label such as 'PR description' or 'finding 3'" }),
					snippet: Type.String({ description: "The text to judge, copied verbatim" }),
					context: Type.Optional(Type.String({ description: "Verbatim supporting material the rule asks for" })),
				}),
				{ minItems: 1, maxItems: 4 },
			),
		}),
		defaultActive: false,
		exposure: "model-only",
		executionMode: "sequential",

		async execute(_toolCallId, params, signal, _onUpdate, ctx) {
			const config = parseRules(await readFile(RULES_PATH, "utf8"));
			if (!Object.hasOwn(config.rules, params.rule)) throw new Error(`Unknown rule "${params.rule}". Rules: ${Object.keys(config.rules).join(", ")}`);
			const rule = config.rules[params.rule];
			const { provider, id } = config.model;
			const model = ctx.modelRegistry.findOfType("classifier", provider, id);
			if (!model) throw new Error(`Decision model unavailable: ${provider}/${id} is not registered`);
			const question = rule.type === "bool"
				? { type: rule.type, instructions: rule.instructions, criteria: rule.criteria }
				: { type: rule.type, instructions: rule.instructions, criteria: rule.criteria };

			const results = await Promise.all(
				params.items.map(async (item): Promise<Verdict> => {
					const state = { ref: item.ref, snippet: item.snippet, ...(item.context ? { context: item.context } : {}) };
					// shortcut: size is estimated before the request; use a tokenizer if the service stops reporting usage.
					if (model.contextWindow && Buffer.byteLength(JSON.stringify({ state, question })) > 4 * model.contextWindow) {
						return { ref: item.ref, verdict: "too_large" };
					}
					const timeout = AbortSignal.timeout(30_000);
					const result = await ctx.modelRegistry.classify(model, { state, questions: { rule: question } }, {
						signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
					});
					if (result.stopReason !== "stop") throw new Error(`Decision model failed: ${result.errorMessage ?? result.stopReason}`);
					// The service may accept more than the registered window, so check the reported input size.
					if (model.contextWindow && (result.usage?.input ?? 0) > model.contextWindow) return { ref: item.ref, verdict: "too_large" };
					return { ref: item.ref, ...judge(rule, result.answers.rule, config.threshold) };
				}),
			);

			const lines = results.map(({ ref, verdict, p, label }) =>
				`- ${JSON.stringify(ref)}: ${verdict}${label && label !== verdict ? ` (${label})` : ""}${p === undefined ? "" : ` p=${p.toFixed(2)}`}`,
			);
			return {
				content: [{ type: "text", text: [`${params.rule} via ${provider}/${id}, threshold ${config.threshold}`, ...lines].join("\n") }],
				details: { rule: params.rule, model: `${provider}/${id}`, results },
			};
		},
	});
}
