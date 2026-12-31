/**
 * Registers the local Ollama classifier used by decision-rules.ts: `ollama/d3:4b`.
 *
 * Ollama serves decision models at /v1/systemone, which Pi's built-in System One client speaks.
 * Requires Ollama at localhost:11434 with the model pulled.
 */

import { builtinProviders } from "@earendil-works/pi-ai/providers/all";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

export default function (pi: ExtensionAPI) {
	// Pi's built-in System One client, built once per extension load.
	const typesafe = builtinProviders().find((provider) => provider.id === "typesafe")!;

	pi.registerProvider("ollama", {
		baseUrl: "http://localhost:11434/v1",
		apiKey: "ollama",
		// Registered providers must name their classifier, even for a built-in API.
		classifiers: {
			"typesafe-system-one": { classify: (model, context, options) => typesafe.classify!(model, context, options) },
		},
		models: [
			{
				type: "classifier",
				id: "d3:4b",
				name: "d3:4b",
				api: "typesafe-system-one",
				input: ["text"],
				cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
				contextWindow: 4096,
			},
		],
	});
}
